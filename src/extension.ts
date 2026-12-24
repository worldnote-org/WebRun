/**
 * WorldNote Launch - VS Code Extension
 * Auto-detect project types and run dev servers with one click
 */

import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { ProjectDetector } from './detector';
import { CommandMapper, detectPackageManager } from './commandMapper';
import { TerminalRunner } from './terminalRunner';
import { StatusBarManager } from './statusBar';
import { CommandConfig, ProjectInfo, ProjectType, RunConfig, DetectionResult } from './types';

const MANUAL_OVERRIDE_KEY = 'webrun.manualProjectType';
const DETECTION_DEBOUNCE_MS = 1000;

interface ManualOverride {
	type: ProjectType;
	displayName: string;
}

let extensionContext: vscode.ExtensionContext;
let statusBarManager: StatusBarManager;
let terminalRunner: TerminalRunner;
let currentProject: ProjectInfo | null = null;
let currentRunConfig: RunConfig | null = null;
let detectionDebounceTimer: NodeJS.Timeout | undefined;

function getActiveWorkspaceRoot(): string | null {
	const workspaceFolders = vscode.workspace.workspaceFolders;
	if (!workspaceFolders || workspaceFolders.length === 0) {
		return null;
	}

	const activeEditor = vscode.window.activeTextEditor;
	if (activeEditor && workspaceFolders.length > 1) {
		const folder = vscode.workspace.getWorkspaceFolder(activeEditor.document.uri);
		if (folder) {
			return folder.uri.fsPath;
		}
	}

	return workspaceFolders[0].uri.fsPath;
}

function getConfig() {
	return vscode.workspace.getConfiguration('webrun');
}

function applyStatusBarVisibility(): void {
	if (getConfig().get<boolean>('showStatusBar', true)) {
		statusBarManager.show();
		statusBarManager.updateProjectInfo(currentProject);
	} else {
		statusBarManager.hide();
	}
}

export function activate(context: vscode.ExtensionContext) {
	extensionContext = context;

	statusBarManager = new StatusBarManager();
	terminalRunner = new TerminalRunner(context, () => {
		statusBarManager.setRunning(false);
	});

	if (getConfig().get<boolean>('autoDetect', true)) {
		void detectProject();
	}

	context.subscriptions.push(
		vscode.commands.registerCommand('webrun.run', async () => {
			await runProject();
		}),
		vscode.commands.registerCommand('webrun.stop', async () => {
			await stopProject();
		}),
		vscode.commands.registerCommand('webrun.restart', async () => {
			await restartProject();
		}),
		vscode.commands.registerCommand('webrun.detect', async () => {
			await detectProject(true, true);
		}),
		vscode.commands.registerCommand('webrun.showProjectInfo', async () => {
			await showProjectInfo();
		}),
		vscode.commands.registerCommand('webrun.selectProjectType', async () => {
			await selectProjectType();
		}),
		vscode.commands.registerCommand('webrun.openFile', async (uri?: vscode.Uri) => {
			await openHtmlFile(uri);
		}),
		vscode.workspace.onDidChangeWorkspaceFolders(() => {
			if (getConfig().get<boolean>('autoDetect', true)) {
				void detectProject();
			}
		}),
		vscode.workspace.onDidChangeConfiguration((e) => {
			if (e.affectsConfiguration('webrun.showStatusBar')) {
				applyStatusBarVisibility();
			}
			if ((e.affectsConfiguration('webrun.liveServerPort') ||
				e.affectsConfiguration('webrun.customCommands')) &&
				currentProject) {
				currentRunConfig = new CommandMapper().getRunConfig(currentProject);
			}
		}),
		statusBarManager,
		{ dispose: () => terminalRunner.dispose() }
	);

	const debouncedDetection = (uri: vscode.Uri) => {
		if (!getConfig().get<boolean>('autoDetect', true)) {
			return;
		}
		if (uri.fsPath.includes(`${path.sep}node_modules${path.sep}`)) {
			return;
		}
		if (detectionDebounceTimer) {
			clearTimeout(detectionDebounceTimer);
		}
		detectionDebounceTimer = setTimeout(() => {
			void detectProject();
		}, DETECTION_DEBOUNCE_MS);
	};

	const watcher = vscode.workspace.createFileSystemWatcher('**/package.json');
	context.subscriptions.push(
		watcher,
		watcher.onDidChange(debouncedDetection),
		watcher.onDidCreate(debouncedDetection),
		watcher.onDidDelete(debouncedDetection)
	);

	applyStatusBarVisibility();
}

async function detectProject(
	showMessage: boolean = false,
	clearOverride: boolean = false
): Promise<DetectionResult | null> {
	const rootPath = getActiveWorkspaceRoot();

	if (!rootPath) {
		if (showMessage) {
			vscode.window.showWarningMessage('WorldNote Launch: No workspace folder open');
		}
		currentProject = null;
		currentRunConfig = null;
		statusBarManager.updateProjectInfo(null);
		return null;
	}

	if (clearOverride) {
		await extensionContext.workspaceState.update(MANUAL_OVERRIDE_KEY, undefined);
	}

	const detector = new ProjectDetector(rootPath);
	const mapper = new CommandMapper();

	try {
		const detected = await detector.detect();
		const override = extensionContext.workspaceState.get<ManualOverride>(MANUAL_OVERRIDE_KEY);
		if (override && override.type !== 'fullstack') {
			detected.type = override.type;
			detected.displayName = override.displayName;
			detected.frontendPath = undefined;
			detected.backendPath = undefined;
		}

		currentProject = detected;
		currentRunConfig = mapper.getRunConfig(currentProject);

		if (getConfig().get<boolean>('showStatusBar', true)) {
			statusBarManager.updateProjectInfo(currentProject);
		}

		if (showMessage) {
			if (currentProject.type !== 'unknown') {
				vscode.window.showInformationMessage(
					`WorldNote Launch: Detected ${currentProject.displayName} project`
				);
			} else {
				vscode.window.showWarningMessage(
					'WorldNote Launch: Could not detect project type. Click the status bar to select manually.'
				);
			}
		}

		return { project: currentProject, runConfig: currentRunConfig };
	} catch (error) {
		console.error('WorldNote Launch detection error:', error);
		if (showMessage) {
			vscode.window.showErrorMessage('WorldNote Launch: Error detecting project type');
		}
		return null;
	}
}

async function withMissingDepsInstall(config: RunConfig): Promise<RunConfig | null> {
	const targets: CommandConfig[] = [];
	if (config.single && !config.single.useBuiltInServer) {
		targets.push(config.single);
	}
	if (config.frontend && !config.frontend.useBuiltInServer) {
		targets.push(config.frontend);
	}
	if (config.backend && !config.backend.useBuiltInServer) {
		targets.push(config.backend);
	}

	const missing = targets.filter((cmd) => {
		if (!cmd.cwd) {
			return false;
		}
		const hasPkg = fs.existsSync(path.join(cmd.cwd, 'package.json'));
		const hasModules = fs.existsSync(path.join(cmd.cwd, 'node_modules'));
		return hasPkg && !hasModules;
	});

	if (missing.length === 0) {
		return config;
	}

	const choice = await vscode.window.showWarningMessage(
		'WorldNote Launch: node_modules is missing. Install dependencies before starting?',
		'Install & Run',
		'Run Anyway',
		'Cancel'
	);

	if (choice === 'Cancel' || !choice) {
		return null;
	}
	if (choice === 'Run Anyway') {
		return config;
	}

	const installPrefix = (cwd: string) => {
		const pm = detectPackageManager(cwd);
		return `${pm} install && `;
	};

	const prefixIfMissing = (cmd?: CommandConfig): CommandConfig | undefined => {
		if (!cmd || !missing.includes(cmd) || !cmd.cwd) {
			return cmd;
		}
		return { ...cmd, command: `${installPrefix(cmd.cwd)}${cmd.command}` };
	};

	return {
		single: prefixIfMissing(config.single),
		frontend: prefixIfMissing(config.frontend),
		backend: prefixIfMissing(config.backend),
	};
}

async function openHtmlFile(uri?: vscode.Uri): Promise<void> {
	const targetUri = uri ?? vscode.window.activeTextEditor?.document.uri;
	if (!targetUri) {
		vscode.window.showWarningMessage('WorldNote Launch: No HTML file selected');
		return;
	}

	const filePath = targetUri.fsPath;
	const folder = vscode.workspace.getWorkspaceFolder(targetUri);
	const rootPath = folder ? folder.uri.fsPath : path.dirname(filePath);
	const activeFile = path.relative(rootPath, filePath).split(path.sep).join('/');
	const port = getConfig().get<number>('liveServerPort', 5500);

	const runConfig: RunConfig = {
		single: {
			command: '',
			label: 'Live Server',
			cwd: rootPath,
			port: Number.isInteger(port) && port > 0 && port < 65536 ? port : 5500,
			autoOpen: true,
			activeFile,
			useBuiltInServer: true,
		},
	};

	currentRunConfig = runConfig;
	const started = await terminalRunner.run(runConfig, true);
	if (started) {
		statusBarManager.setRunning(true);
	}
}

async function runProject(): Promise<void> {
	if (!currentProject || !currentRunConfig) {
		const result = await detectProject();
		if (!result) {
			vscode.window.showErrorMessage('WorldNote Launch: No project detected');
			return;
		}
	}

	if (currentProject?.type === 'unknown') {
		const result = await vscode.window.showWarningMessage(
			'WorldNote Launch: Could not detect project type. Would you like to select manually?',
			'Select Project Type',
			'Cancel'
		);

		if (result === 'Select Project Type') {
			await selectProjectType();
		}
		return;
	}

	if (currentProject) {
		currentRunConfig = new CommandMapper().getRunConfig(currentProject);
	}

	if (currentRunConfig) {
		const resolvedConfig = await withMissingDepsInstall(currentRunConfig);
		if (!resolvedConfig) {
			return;
		}
		const started = await terminalRunner.run(resolvedConfig);
		if (started) {
			statusBarManager.setRunning(true);
		}
	}
}

async function stopProject(): Promise<void> {
	await terminalRunner.stop();
	statusBarManager.setRunning(false);
}

async function restartProject(): Promise<void> {
	if (!currentRunConfig) {
		await runProject();
		return;
	}
	const started = await terminalRunner.restart(currentRunConfig);
	statusBarManager.setRunning(started);
}

async function showProjectInfo(): Promise<void> {
	if (!currentProject) {
		await detectProject(true);
		return;
	}

	const items: vscode.QuickPickItem[] = [
		{
			label: '$(info) Project Information',
			kind: vscode.QuickPickItemKind.Separator,
		},
		{
			label: `Type: ${currentProject.displayName}`,
			description: currentProject.type,
		},
		{
			label: `Path: ${currentProject.rootPath}`,
		},
	];

	if (currentRunConfig?.single) {
		items.push({
			label: `Command: ${currentRunConfig.single.command || 'Built-in Live Server'}`,
			description: currentRunConfig.single.label,
		});
	}

	if (currentRunConfig?.frontend && currentRunConfig?.backend) {
		items.push(
			{
				label: `Frontend: ${currentRunConfig.frontend.command}`,
				description: currentRunConfig.frontend.label,
			},
			{
				label: `Backend: ${currentRunConfig.backend.command}`,
				description: currentRunConfig.backend.label,
			}
		);
	}

	items.push(
		{
			label: '',
			kind: vscode.QuickPickItemKind.Separator,
		},
		{
			label: '$(play) Run Project',
			description: 'Start the dev server',
		},
		{
			label: '$(refresh) Re-detect Project',
			description: 'Scan workspace again (clears manual override)',
		},
		{
			label: '$(edit) Select Project Type Manually',
			description: 'Override auto-detection',
		}
	);

	const selected = await vscode.window.showQuickPick(items, {
		title: 'WorldNote Launch - Project Info',
		placeHolder: 'Select an action',
	});

	if (selected?.label === '$(play) Run Project') {
		await runProject();
	} else if (selected?.label === '$(refresh) Re-detect Project') {
		await detectProject(true, true);
	} else if (selected?.label === '$(edit) Select Project Type Manually') {
		await selectProjectType();
	}
}

async function selectProjectType(): Promise<void> {
	const projectTypes: Array<{ label: string; description: string; type: ProjectType }> = [
		{ label: 'Static HTML', description: 'Plain HTML/CSS/JS files', type: 'static-html' },
		{ label: 'React + Vite', description: 'React with Vite bundler', type: 'react-vite' },
		{ label: 'Create React App', description: 'React with CRA', type: 'react-cra' },
		{ label: 'Next.js', description: 'Next.js React framework', type: 'nextjs' },
		{ label: 'Vue + Vite', description: 'Vue with Vite bundler', type: 'vue-vite' },
		{ label: 'Vue CLI', description: 'Vue with CLI', type: 'vue-cli' },
		{ label: 'Nuxt.js', description: 'Nuxt Vue framework', type: 'nuxtjs' },
		{ label: 'Angular', description: 'Angular framework', type: 'angular' },
		{ label: 'Svelte', description: 'Svelte/SvelteKit', type: 'svelte' },
		{ label: 'Astro', description: 'Astro framework', type: 'astro' },
		{ label: 'Remix', description: 'Remix framework', type: 'remix' },
		{ label: 'Node.js Backend', description: 'Generic Node.js server', type: 'node-backend' },
		{ label: 'Express.js', description: 'Express web server', type: 'express' },
		{ label: 'Fastify', description: 'Fastify web server', type: 'fastify' },
		{ label: 'NestJS', description: 'NestJS framework', type: 'nestjs' },
		{ label: 'Flask', description: 'Python Flask', type: 'python-flask' },
		{ label: 'Django', description: 'Python Django', type: 'python-django' },
		{ label: 'FastAPI', description: 'Python FastAPI', type: 'python-fastapi' },
		{ label: 'Python App', description: 'Generic Python script', type: 'python-generic' },
	];

	const selected = await vscode.window.showQuickPick(projectTypes, {
		title: 'WorldNote Launch - Select Project Type',
		placeHolder: 'Choose your project type',
	});

	if (!selected) {
		return;
	}

	if (!currentProject) {
		const rootPath = getActiveWorkspaceRoot();
		if (!rootPath) {
			vscode.window.showWarningMessage('WorldNote Launch: No workspace folder open');
			return;
		}
		currentProject = {
			type: selected.type,
			name: path.basename(rootPath),
			displayName: selected.label,
			rootPath,
			hasPackageJson: false,
			hasPythonProject: false,
		};
	} else {
		currentProject.type = selected.type;
		currentProject.displayName = selected.label;
		currentProject.frontendPath = undefined;
		currentProject.backendPath = undefined;
	}

	await extensionContext.workspaceState.update(MANUAL_OVERRIDE_KEY, {
		type: selected.type,
		displayName: selected.label,
	} satisfies ManualOverride);

	currentRunConfig = new CommandMapper().getRunConfig(currentProject);
	if (getConfig().get<boolean>('showStatusBar', true)) {
		statusBarManager.updateProjectInfo(currentProject);
	}

	vscode.window.showInformationMessage(
		`WorldNote Launch: Project type set to ${selected.label}`
	);
}

export function deactivate() {
	if (detectionDebounceTimer) {
		clearTimeout(detectionDebounceTimer);
		detectionDebounceTimer = undefined;
	}

	if (terminalRunner) {
		terminalRunner.dispose();
	}
	if (statusBarManager) {
		statusBarManager.dispose();
	}
}
