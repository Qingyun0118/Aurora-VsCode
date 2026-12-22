#!/usr/bin/python3
"""Install or remove Aurora's fixed desktop renderer. No VS Code APIs required."""
import argparse
import base64
import fcntl
import hashlib
import json
import os
from pathlib import Path
import secrets
import stat
import sys
from contextlib import contextmanager


APP = Path('/usr/share/code/resources/app')
ENTRY = Path('vs/code/electron-browser/workbench/workbench.js')
RENDERER = Path(__file__).absolute().parents[1] / 'media/renderer.js'
LIMIT = 2 * 1024 * 1024
START = b'\n;/* Aurora-VsCode:start v1 '
END = b'\n/* Aurora-VsCode:end */\n'
OTHER = (b'/*ext-backgroundCover-', b'/*ext.backgroundCover.',
         b'__backgroundCoverBootstrap', b'/*background-cover-media-csp-start*/')


class Refuse(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


@contextmanager
def directory(path, *, privileged=False):
    """Pin the actual directory, including each ancestor, without following links."""
    if path.anchor != '/' or '..' in path.parts:
        raise Refuse('unsupported', '请使用不含 .. 的绝对路径。')
    flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
    fd = os.open('/', flags)
    try:
        for part in path.parts[1:]:
            child = os.open(part, flags, dir_fd=fd)
            os.close(fd)
            fd = child
            if privileged:
                info = os.fstat(fd)
                if info.st_uid != 0 or info.st_mode & 0o002 or (info.st_gid != 0 and info.st_mode & 0o020):
                    raise Refuse('unsupported', '系统安装目录权限异常，请先恢复官方 VS Code 软件包的权限。')
        yield fd
    finally:
        os.close(fd)


def read(folder, name, *, limit=LIMIT, edges=False):
    fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=folder)
    with os.fdopen(fd, 'rb') as stream:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_size > limit:
            raise Refuse('unsupported', f'{name} 不是受支持的独立文件或文件过大。')
        if edges and info.st_size > 131072:
            first = stream.read(65536)
            stream.seek(-65536, os.SEEK_END)
            return first + stream.read(65536), info
        data = stream.read(info.st_size + 1)
        if len(data) != info.st_size:
            raise Refuse('changed', f'读取期间 {name} 已更改，请重新检查。')
        return data, info


def publish(folder, name, data, original=None):
    """Durably publish a new backup or replace the inspected entry under lock."""
    tmp = '.aurora-' + secrets.token_hex(12)
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600, dir_fd=folder)
    try:
        with os.fdopen(fd, 'wb') as stream:
            stream.write(data)
            stream.flush()
            if original:
                os.fchown(fd, original.st_uid, original.st_gid)
                os.fchmod(fd, stat.S_IMODE(original.st_mode))
            else:
                os.fchmod(fd, 0o444)
            os.fsync(fd)
        if original:
            current = os.stat(name, dir_fd=folder, follow_symlinks=False)
            if not os.path.samestat(current, original) or current.st_ctime_ns != original.st_ctime_ns:
                raise Refuse('changed', '操作期间 VS Code 已更改，请重新检查。')
            os.replace(tmp, name, src_dir_fd=folder, dst_dir_fd=folder)
        else:
            # Never replace a pre-existing file, even during a concurrent install.
            os.link(tmp, name, src_dir_fd=folder, dst_dir_fd=folder, follow_symlinks=False)
        os.fsync(folder)
    finally:
        try:
            os.unlink(tmp, dir_fd=folder)
        except FileNotFoundError:
            pass


def digest(data):
    return hashlib.sha256(data).hexdigest().encode()


def split_entry(data):
    if b'/* Aurora-VsCode:' not in data:
        return data, None
    original, _, block = data.partition(START)
    header, _, body = block.partition(b' */\n')
    renderer = body.removesuffix(END)
    if (data.count(b'/* Aurora-VsCode:') != 2 or not body.endswith(END)
            or header != digest(original) + b' ' + digest(renderer)):
        raise Refuse('changed', 'Aurora 标记或入口内容已被修改，已保留现有文件。')
    return original, renderer


def check_conflict(root, entry, folder, full):
    # Background Cover appends its bootstrap to the main bundle. On startup
    # inspect only the edges, then scan the whole bundle before installing.
    with directory(root / 'out/vs/workbench') as bundle:
        main, _ = read(bundle, 'workbench.desktop.main.js', limit=128 * 1024 * 1024,
                       edges=not full)
    html, _ = read(folder, 'workbench.html')
    if any(marker in data for data in (entry, html, main) for marker in OTHER):
        raise Refuse('conflict', '检测到 Background Cover 补丁。请先用原插件移除补丁并重载窗口。')


def run(action, root):
    privileged = os.geteuid() == 0 and action != 'status'
    if privileged and root != APP:
        raise Refuse('unsupported', '管理员操作仅支持标准的 VS Code 安装路径。')
    with directory(root, privileged=privileged) as app:
        product = json.loads(read(app, 'product.json')[0])
    if not isinstance(product, dict) or product.get('applicationName') != 'code':
        raise Refuse('unsupported', '仅支持 Ubuntu 桌面版 Visual Studio Code。')
    checks = product.get('checksums')
    if not isinstance(checks, dict) or not checks.get(str(ENTRY)):
        raise Refuse('unsupported', '找不到 VS Code 工作台入口的原始校验值。')

    with directory(root / 'out' / ENTRY.parent, privileged=privileged) as folder:
        fcntl.flock(folder, fcntl.LOCK_SH if action == 'status' else fcntl.LOCK_EX)
        current, info = read(folder, ENTRY.name)
        original, old = split_entry(current)
        if action != 'restore':
            check_conflict(root, original, folder, action == 'install')
        if action == 'restore' and old is None:
            return 'clean', '未检测到 Aurora 壁纸补丁。'
        actual = base64.b64encode(hashlib.sha256(original).digest()).decode().rstrip('=')
        if actual != checks[str(ENTRY)]:
            raise Refuse('changed', '入口与当前 VS Code 版本不匹配，已保留文件。请先修复 VS Code。')
        if old is None and root == APP:
            # Previously installed CSS tools may have left the workbench world-writable.
            # Do not put executable code in such a directory, even with authorization.
            if os.fstat(folder).st_mode & 0o002 or info.st_mode & 0o002:
                raise Refuse('unsupported', '工作台允许其他用户写入。请重新安装官方 VS Code 软件包以恢复权限，然后刷新。主题同步仍可使用。')
        if old is None and action == 'status':
            return 'clean', '尚未安装工作台壁纸。'

        backup = '.aurora-vscode-' + digest(original).decode() + '.bak'
        try:
            saved, _ = read(folder, backup)
        except FileNotFoundError:
            saved = None
        if saved is not None and saved != original:
            raise Refuse('changed', '原始备份已被修改，未覆盖任何文件。')
        if action != 'restore':
            with directory(RENDERER.parent) as media:
                renderer, _ = read(media, RENDERER.name, limit=512 * 1024)
            if not renderer.strip() or b'/* Aurora-VsCode:' in renderer or b'\0' in renderer:
                raise Refuse('unsupported', '壁纸渲染文件无效，请重新安装扩展。')
            if old == renderer and saved is not None:
                return 'installed', '工作台壁纸已安装。'
            if action == 'status':
                raise Refuse('changed', '壁纸组件或备份需要更新，请重新启用工作台壁纸。')

        if info.st_mode & 0o7000 or (root == APP and (info.st_mode & 0o002 or (info.st_gid != 0 and info.st_mode & 0o020))):
            raise Refuse('unsupported', '入口权限异常，请先恢复官方 VS Code 软件包的权限。')
        if info.st_uid != os.geteuid():
            # Avoid prompting for root when the elevated check would refuse,
            # e.g. if another background extension left a world-writable folder.
            if root == APP:
                with directory(root / 'out' / ENTRY.parent, privileged=True):
                    if info.st_uid != 0:
                        raise Refuse('unsupported', '入口所有者异常，请先修复 VS Code 安装。')
            raise Refuse('permission', '需要 VS Code 安装文件所有者的权限。')
        if action == 'restore':
            # The verified prefix also allows recovery if the backup disappeared.
            publish(folder, ENTRY.name, original, info)
            if saved is not None:
                os.unlink(backup, dir_fd=folder)
            return 'clean', '已还原原始入口，请重载所有 VS Code 窗口。'
        if saved is None:
            publish(folder, backup, original)
        if old != renderer:
            block = START + digest(original) + b' ' + digest(renderer) + b' */\n' + renderer + END
            publish(folder, ENTRY.name, original + block, info)
        return 'installed', '已安装工作台壁纸，请重载所有 VS Code 窗口。'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=('status', 'install', 'restore'))
    parser.add_argument('--app-root', type=Path, default=APP)
    args = parser.parse_args()
    try:
        status, message = run(args.action, args.app_root)
    except Refuse as exc:
        status, message = exc.status, str(exc)
    except PermissionError as exc:
        status, message = 'permission', f'没有访问 VS Code 安装文件的权限。{exc}'
    except (OSError, ValueError) as exc:
        status, message = 'unsupported', f'无法使用此安装。{exc}'
    print(json.dumps({'status': status, 'message': message}, ensure_ascii=False))
    return 0 if status in ('installed', 'clean') else 1


if __name__ == '__main__':
    sys.exit(main())
