import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ProjectDetector } from '../detector';
import { detectPackageManager, extractPortFromCommand } from '../commandMapper';
import { resolveSafePath } from '../liveServer';

function withTempDir(fn: (dir: string) => void | Promise<void>): Promise<void> {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'webrun-test-'));
	return Promise.resolve(fn(dir)).finally(() => {
		fs.rmSync(dir, { recursive: true, force: true });
	});
}

suite('WorldNote Launch Core Suite', () => {
	test('resolveSafePath blocks traversal and sibling prefix bypass', () => {
		const root = path.join(os.tmpdir(), 'webrun-root');
		assert.strictEqual(resolveSafePath(root, '/../../etc/passwd'), null);
		assert.strictEqual(resolveSafePath(root, '/../webrun-root-secret/file.txt'), null);
		assert.strictEqual(resolveSafePath(root, '/%E0%A4%A'), null);
		assert.strictEqual(
			resolveSafePath(root, '/my%20page.html?v=1'),
			path.join(path.resolve(root), 'my page.html')
		);
		assert.strictEqual(
			resolveSafePath(root, '/'),
			path.join(path.resolve(root), 'index.html')
		);
	});

	test('detectPackageManager respects lockfiles', async () => {
		await withTempDir((dir) => {
			assert.strictEqual(detectPackageManager(dir), 'npm');

			fs.writeFileSync(path.join(dir, 'pnpm-lock.yaml'), '');
			assert.strictEqual(detectPackageManager(dir), 'pnpm');

			fs.unlinkSync(path.join(dir, 'pnpm-lock.yaml'));
			fs.writeFileSync(path.join(dir, 'yarn.lock'), '');
			assert.strictEqual(detectPackageManager(dir), 'yarn');

			fs.unlinkSync(path.join(dir, 'yarn.lock'));
			fs.writeFileSync(path.join(dir, 'bun.lockb'), '');
			assert.strictEqual(detectPackageManager(dir), 'bun');
		});
	});

	test('extractPortFromCommand parses explicit ports', () => {
		assert.strictEqual(extractPortFromCommand('vite --port 4000'), 4000);
		assert.strictEqual(extractPortFromCommand('vite --port=5174'), 5174);
		assert.strictEqual(extractPortFromCommand('next dev -p 3001'), 3001);
		assert.strictEqual(extractPortFromCommand('PORT=8080 node server.js'), 8080);
		assert.strictEqual(extractPortFromCommand('vite'), undefined);
		assert.strictEqual(extractPortFromCommand('vite --port 99999'), undefined);
	});

	test('ProjectDetector identifies React+Vite, Django, and Static HTML', async () => {
		await withTempDir(async (dir) => {
			fs.writeFileSync(
				path.join(dir, 'package.json'),
				JSON.stringify({ dependencies: { react: '^18.0.0' }, devDependencies: { vite: '^5.0.0' } })
			);
			const result = await new ProjectDetector(dir).detect();
			assert.strictEqual(result.type, 'react-vite');
		});

		await withTempDir(async (dir) => {
			fs.writeFileSync(path.join(dir, 'manage.py'), '# django');
			const result = await new ProjectDetector(dir).detect();
			assert.strictEqual(result.type, 'python-django');
		});

		await withTempDir(async (dir) => {
			fs.writeFileSync(path.join(dir, 'index.html'), '<h1>hi</h1>');
			const result = await new ProjectDetector(dir).detect();
			assert.strictEqual(result.type, 'static-html');
		});
	});
});
