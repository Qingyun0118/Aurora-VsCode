"""Black-box installer tests: only disposable app and extension directories."""
import base64
import hashlib
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor

SCRIPT = Path(__file__).resolve().parents[1] / 'scripts/wallpaper.py'
ENTRY = 'vs/code/electron-browser/workbench/workbench.js'
SOURCE = b'void "test VS Code desktop startup";\r\n//# sourceMappingURL=test.map'


class InstallerTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.work = Path(temp.name)
        self.app = self.work / 'Code 封装/resources/app'
        self.entry = self.app / 'out' / ENTRY
        self.entry.parent.mkdir(parents=True)
        self.html = self.entry.with_name('workbench.html')
        self.html.write_bytes(b'<html><body>VS Code</body></html>')
        self.main = self.app / 'out/vs/workbench/workbench.desktop.main.js'
        self.main.parent.mkdir()
        self.main.write_bytes(b'void 0;')
        self.tool = self.work / 'scripts/wallpaper.py'
        self.tool.parent.mkdir()
        shutil.copyfile(SCRIPT, self.tool)
        self.js = self.work / 'media/renderer.js'
        self.js.parent.mkdir()
        self.js.write_bytes(b'(() => { /* Aurora */ })();\n')
        self.release(SOURCE)
        self.entry.chmod(0o640)
        self.run_as = {}
        if os.geteuid() == 0:
            # CI containers may run the tests as root. The installer itself
            # must never be allowed to use a custom root when privileged.
            self.run_as = dict(user=65534, group=65534, extra_groups=[])
            for item in [self.work, *self.work.rglob('*')]:
                os.chown(item, 65534, 65534)

    def release(self, data):
        self.entry.write_bytes(data)
        checksum = base64.b64encode(hashlib.sha256(data).digest()).decode().rstrip('=')
        (self.app / 'product.json').write_text(json.dumps({
            'applicationName': 'code', 'checksums': {ENTRY: checksum}
        }))

    def invoke(self, action, expected, root=None):
        result = subprocess.run([sys.executable, '-I', str(self.tool), action,
                                 '--app-root', str(root or self.app)],
                                capture_output=True, timeout=8, **self.run_as)
        self.assertEqual(result.stderr, b'')
        answer = json.loads(result.stdout)
        self.assertEqual(answer['status'], expected, answer)
        self.assertTrue(answer['message'])
        self.assertEqual(result.returncode, int(expected not in ('clean', 'installed')))

    def backups(self):
        return list(self.entry.parent.glob('.aurora-vscode-*.bak'))

    def test_install_update_and_restore(self):
        previous = self.entry.stat()
        other = {p: p.read_bytes() for p in (self.html, self.main, self.app / 'product.json')}
        self.invoke('status', 'clean')
        self.invoke('install', 'installed')
        self.invoke('status', 'installed')
        patched = self.entry.read_bytes()
        self.assertTrue(patched.startswith(SOURCE + b'\n;/* Aurora-VsCode:start'))
        self.assertIn(self.js.read_bytes(), patched)
        backup, = self.backups()
        self.assertEqual(backup.read_bytes(), SOURCE)
        self.assertEqual(stat.S_IMODE(backup.stat().st_mode) & 0o222, 0)
        changed = self.entry.stat()
        self.invoke('install', 'installed')
        self.assertEqual(self.entry.stat().st_ino, changed.st_ino)
        self.js.write_bytes(b'(() => { /* version two */ })()')
        self.invoke('status', 'changed')
        self.assertEqual(self.entry.read_bytes(), patched)
        self.invoke('install', 'installed')
        self.assertEqual(self.entry.read_bytes().count(b'Aurora-VsCode:start'), 1)
        self.assertIn(self.js.read_bytes(), self.entry.read_bytes())
        self.assertEqual(backup.read_bytes(), SOURCE)
        self.js.unlink()
        self.invoke('restore', 'clean')
        self.invoke('restore', 'clean')
        self.assertEqual(self.entry.read_bytes(), SOURCE)
        self.assertEqual(self.backups(), [])
        for info in (changed, self.entry.stat()):
            self.assertEqual((info.st_mode, info.st_uid, info.st_gid),
                             (previous.st_mode, previous.st_uid, previous.st_gid))
        for path, data in other.items():
            self.assertEqual(path.read_bytes(), data)

    def test_corrupt_backup_and_missing_backup(self):
        self.invoke('install', 'installed')
        patched = self.entry.read_bytes()
        backup, = self.backups()
        backup.chmod(0o644)
        backup.write_bytes(b'unverified original')
        for action in ('status', 'install', 'restore'):
            self.invoke(action, 'changed')
        self.assertEqual(self.entry.read_bytes(), patched)
        self.assertEqual(backup.read_bytes(), b'unverified original')
        backup.unlink()
        self.invoke('restore', 'clean')
        self.assertEqual(self.entry.read_bytes(), SOURCE)

    def test_vscode_upgrade_never_restores_outdated_entry(self):
        self.invoke('install', 'installed')
        current = SOURCE + b'\n// new version\n'
        self.release(current)
        self.invoke('status', 'clean')
        self.invoke('restore', 'clean')
        self.assertEqual(self.entry.read_bytes(), current)
        self.invoke('install', 'installed')
        self.invoke('restore', 'clean')
        self.assertEqual(self.entry.read_bytes(), current)

    def test_changes_to_either_side_or_inside_block_are_preserved(self):
        self.invoke('install', 'installed')
        patch = self.entry.read_bytes()
        for other in (patch + b'// after', b'// before\n' + patch,
                      patch[:-10], patch.replace(b'/* Aurora */', b'/* edit */')):
            self.entry.write_bytes(other)
            self.invoke('install', 'changed')
            self.invoke('restore', 'changed')
            self.assertEqual(self.entry.read_bytes(), other)

    def test_conflicting_background_cover(self):
        marker = b'/*ext-backgroundCover-start*/\n/*ext-backgroundCover-end*/'
        self.main.write_bytes(b'x' * 190000 + marker)
        self.invoke('status', 'conflict')
        self.invoke('install', 'conflict')
        self.main.write_bytes(b'x' * 100000 + marker + b'x' * 100000)
        self.invoke('install', 'conflict')
        self.assertEqual(self.backups(), [])
        self.assertEqual(self.entry.read_bytes(), SOURCE)
        self.main.write_bytes(b'void 0;')
        self.invoke('install', 'installed')
        self.main.write_bytes(marker)
        self.invoke('restore', 'clean')
        self.assertEqual(self.main.read_bytes(), marker)

    def test_invalid_installation(self):
        self.entry.write_bytes(b'unexpected workbench')
        self.invoke('install', 'changed')
        self.assertEqual(self.entry.read_bytes(), b'unexpected workbench')
        (self.app / 'product.json').write_text('{}')
        self.invoke('install', 'unsupported')
        self.assertEqual(self.backups(), [])

    def test_symlinks_hardlinks_and_parent_references_refused(self):
        alias = self.work / 'alias'
        alias.symlink_to(self.app)
        self.invoke('install', 'unsupported', alias)
        self.invoke('install', 'unsupported', self.app / 'out/..')
        original = self.work / 'untouched'
        self.entry.rename(original)
        self.entry.symlink_to(original)
        self.invoke('install', 'unsupported')
        self.entry.unlink()
        self.entry.hardlink_to(original)
        self.invoke('install', 'unsupported')
        self.assertEqual(original.read_bytes(), SOURCE)

    def test_permission_error_is_non_destructive(self):
        self.entry.parent.chmod(0o555)
        try:
            self.invoke('install', 'permission')
            self.assertEqual(self.entry.read_bytes(), SOURCE)
            self.assertEqual(self.backups(), [])
        finally:
            self.entry.parent.chmod(0o755)

    def test_concurrent_installs_serialize(self):
        with ThreadPoolExecutor(max_workers=3) as pool:
            jobs = [pool.submit(self.invoke, 'install', 'installed') for _ in range(3)]
            for job in jobs:
                job.result()
        self.assertEqual(self.entry.read_bytes().count(b'Aurora-VsCode:start'), 1)
        self.assertEqual(len(self.backups()), 1)
        self.invoke('restore', 'clean')
        self.assertEqual(self.entry.read_bytes(), SOURCE)


if __name__ == '__main__':
    unittest.main()
