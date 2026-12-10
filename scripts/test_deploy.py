"""使用隔离目录与命令替身验证部署失败路径，不连接生产服务器。"""
import io
import json
import os
from pathlib import Path
import subprocess
import tarfile
import tempfile
import unittest
import hashlib

ROOT = Path(__file__).resolve().parent

MOCK = r'''#!/usr/bin/env python3
import json, os, pathlib, shutil, sys
root = pathlib.Path(os.environ['DEPLOY_TEST_ROOT'])
args = sys.argv[1:]
name = pathlib.Path(sys.argv[0]).name
with (root / 'calls').open('a') as f:
    f.write(json.dumps([name, *args]) + '\n')
if name == 'sleep':
    sys.exit(0)
if name == 'sudo':
    print(json.dumps(args))
    sys.exit(0)
if name == 'curl':
    if '--resolve' in args:
        current = (root / 'current').read_text()
        print(json.dumps({'ok': True, 'version': '3.2.0' if current == 'old' else ('broken' if os.environ.get('FAIL_HEALTH') else '3.2.1')}))
    else:
        target = pathlib.Path(args[args.index('-o') + 1])
        source = 'release.json' if '/releases/tags/' in ' '.join(args) else target.name
        shutil.copyfile(root / 'fixtures' / source, target)
    sys.exit(0)
if name == 'docker':
    if args[0] == 'compose':
        if 'ps' in args:
            print('application-container')
        elif 'exec' in args:
            if os.environ.get('FAIL_BACKUP'): sys.exit(1)
            print('-- MySQL backup\n' + '\n'.join(str(i) for i in range(1000)))
        elif 'up' in args:
            image = (root / 'config' / 'image.yaml').read_text()
            (root / 'current').write_text('old' if 'sha256:old' in image else 'new')
            if os.environ.get('FAIL_START') and 'sha256:new' in image: sys.exit(1)
        else:
            sys.exit(91)
    elif args[0] == 'inspect':
        print('PUBLIC_ORIGIN=https://test.example' if '.Config.Env' in args[2] else 'sha256:old')
    elif args[:2] == ['image', 'inspect']:
        print('amd64' if '.Architecture' in args[3] else 'sha256:new')
    elif args[0] not in ('load', 'tag'):
        sys.exit(92)
    sys.exit(0)
sys.exit(93)
'''


@unittest.skipIf(os.name == 'nt', '部署执行测试在 Linux CI 中运行')
class DeployTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='qingyin-deploy-test-')
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        for folder in ('bin', 'config', 'fixtures', 'state'):
            (self.root / folder).mkdir()
        for name in ('docker', 'curl', 'sleep', 'sudo'):
            tool = self.root / 'bin' / name
            tool.write_text(MOCK)
            tool.chmod(0o755)
        (self.root / 'config' / '.env').write_text('TEST_ONLY=1\n')
        (self.root / 'current').write_text('old')
        fixtures = self.root / 'fixtures'
        (fixtures / 'release.json').write_text(json.dumps({
            'tag_name': 'v3.2.1', 'draft': False, 'prerelease': False,
            'author': {'login': 'kkkcreate'},
            'assets': [{'name': n} for n in ('qingyin-server-image.tar.gz', 'qingyin-server-image.tar.gz.sha256')],
        }))
        image = fixtures / 'qingyin-server-image.tar.gz'
        manifest = json.dumps([{'RepoTags': ['qingyin-server:test']}]).encode()
        with tarfile.open(image, 'w:gz') as archive:
            info = tarfile.TarInfo('manifest.json')
            info.size = len(manifest)
            archive.addfile(info, io.BytesIO(manifest))
        (fixtures / 'qingyin-server-image.tar.gz.sha256').write_text(hashlib.sha256(image.read_bytes()).hexdigest() + '  qingyin-server-image.tar.gz\n')
        # 仅在测试副本中替换固定路径及 root 条件，生产脚本不开放可注入参数。
        source = (ROOT / 'deploy.sh').read_text()
        source = source.replace('$EUID == 0', '1 == 1')
        source = source.replace('export PATH=/usr/sbin:/usr/bin:/sbin:/bin', 'export PATH="' + str(self.root / 'bin') + ':$PATH"')
        source = source.replace('/etc/qingyin-deploy', str(self.root / 'config'))
        source = source.replace('/var/lib/qingyin-deploy', str(self.root / 'state'))
        self.script = self.root / 'deploy.sh'
        self.script.write_text(source)

    def run_deploy(self, *args, **env):
        return subprocess.run(['bash', str(self.script), *(args or ('v3.2.1',))],
                              env={**os.environ, 'DEPLOY_TEST_ROOT': str(self.root), **env},
                              text=True, capture_output=True, timeout=30)

    def changed(self):
        log = self.root / 'calls'
        return log.exists() and any('up' in json.loads(line) for line in log.read_text().splitlines())

    def test_success_keeps_backup_and_version(self):
        result = self.run_deploy()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual((self.root / 'current').read_text(), 'new')
        self.assertIn('v3.2.1', (self.root / 'state' / 'history.log').read_text())
        self.assertEqual(len(list((self.root / 'state' / 'backups').glob('*/database.sql.gz'))), 1)

    def test_health_failure_rolls_back(self):
        result = self.run_deploy(FAIL_HEALTH='1')
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual((self.root / 'current').read_text(), 'old')
        self.assertIn('旧版本已恢复', result.stdout)
        self.assertFalse((self.root / 'state' / 'history.log').exists())

    def test_start_failure_rolls_back(self):
        result = self.run_deploy(FAIL_START='1')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('旧版本已恢复', result.stdout)

    def test_backup_failure_does_not_restart(self):
        result = self.run_deploy(FAIL_BACKUP='1')
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(self.changed())

    def test_corrupt_archive_does_not_restart(self):
        (self.root / 'fixtures' / 'qingyin-server-image.tar.gz').write_bytes(b'corrupt')
        result = self.run_deploy()
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(self.changed())

    def test_foreign_release_author_is_rejected(self):
        path = self.root / 'fixtures' / 'release.json'
        data = json.loads(path.read_text())
        data['author']['login'] = 'somebody-else'
        path.write_text(json.dumps(data))
        result = self.run_deploy()
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(self.changed())

    def test_injected_version_is_rejected(self):
        result = self.run_deploy('v3.2.1; id')
        self.assertEqual(result.returncode, 64)
        self.assertFalse(self.changed())

    def test_gateway_rejects_arbitrary_commands(self):
        gateway = self.root / 'gateway.sh'
        gateway.write_text((ROOT / 'deploy-gateway.sh').read_text().replace('/usr/bin/sudo', str(self.root / 'bin' / 'sudo')))
        for command in ('id', 'deploy v3.2.1; id', 'deploy v3.2.1\nid', 'deploy ../foo', 'deploy v3.2.1 --help', ''):
            result = subprocess.run(['bash', str(gateway)], env={**os.environ, 'SSH_ORIGINAL_COMMAND': command}, capture_output=True)
            self.assertEqual(result.returncode, 64, command)
        result = subprocess.run(['bash', str(gateway)], env={**os.environ, 'DEPLOY_TEST_ROOT': str(self.root), 'SSH_ORIGINAL_COMMAND': 'deploy v3.2.1'}, text=True, capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout), ['-n', '/usr/local/sbin/qingyin-deploy', 'v3.2.1'])


if __name__ == '__main__':
    unittest.main()
