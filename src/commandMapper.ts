/**
 * WorldNote Launch - Command Mapper
 * Maps detected project types to appropriate run commands
 */

import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import { ProjectType, ProjectInfo, RunConfig, CommandConfig } from './types';

interface PackageJson {
  scripts?: Record<string, string>;
}

export type PackageManager = 'npm' | 'pnpm' | 'yarn' | 'bun';

/**
 * Detect the package manager from lockfiles in rootPath (defaults to npm).
 */
export function detectPackageManager(rootPath: string): PackageManager {
  if (fs.existsSync(path.join(rootPath, 'pnpm-lock.yaml'))) {
    return 'pnpm';
  }
  if (fs.existsSync(path.join(rootPath, 'yarn.lock'))) {
    return 'yarn';
  }
  if (fs.existsSync(path.join(rootPath, 'bun.lock')) || fs.existsSync(path.join(rootPath, 'bun.lockb'))) {
    return 'bun';
  }
  return 'npm';
}

function runScriptCommand(pm: PackageManager, script: string): string {
  if (script === 'start' && (pm === 'npm' || pm === 'yarn')) {
    return `${pm} start`;
  }
  return `${pm} run ${script}`;
}

/**
 * Extract an explicit port from a command or package.json script string.
 * Matches --port 4000, --port=4000, -p 4000, -p=4000, and PORT=4000.
 */
export function extractPortFromCommand(command: string): number | undefined {
  const match = command.match(/(?:--port(?:=|\s+)|(?:^|\s)-p(?:=|\s+)|(?:^|\s)PORT=)(\d{2,5})\b/i);
  if (!match) {
    return undefined;
  }
  const port = Number(match[1]);
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : undefined;
}

export class CommandMapper {
  /**
   * Get the currently active HTML file in the editor (POSIX-normalized relative path).
   */
  private getActiveHtmlFile(rootPath: string): string | undefined {
    const activeEditor = vscode.window.activeTextEditor;
    if (activeEditor) {
      const filePath = activeEditor.document.uri.fsPath;
      const fileName = path.basename(filePath);
      const resolvedRoot = path.resolve(rootPath);
      const rel = path.relative(resolvedRoot, path.resolve(filePath));

      if ((fileName.endsWith('.html') || fileName.endsWith('.htm')) &&
          !rel.startsWith('..') &&
          !path.isAbsolute(rel)) {
        return rel.split(path.sep).join('/');
      }
    }
    return undefined;
  }

  private getConfiguredPort(): number {
    const config = vscode.workspace.getConfiguration('webrun');
    const port = config.get<number>('liveServerPort', 5500);
    return Number.isInteger(port) && port > 0 && port < 65536 ? port : 5500;
  }

  private getConfiguredCustomCommand(type: ProjectType): string | undefined {
    const config = vscode.workspace.getConfiguration('webrun');
    const customCommands = config.get<Record<string, string>>('customCommands', {});
    const cmd = customCommands?.[type];
    return typeof cmd === 'string' && cmd.trim().length > 0 ? cmd.trim() : undefined;
  }

  /**
   * Get run configuration for a detected project
   */
  getRunConfig(project: ProjectInfo): RunConfig {
    if (project.type === 'fullstack' && project.frontendPath && project.backendPath) {
      return this.getFullstackConfig(project);
    }

    return {
      single: this.getCommand(project.type, project.rootPath),
    };
  }

  /**
   * Get command configuration for a specific project type
   */
  private getCommand(type: ProjectType, rootPath: string): CommandConfig {
    const userOverride = this.getConfiguredCustomCommand(type);
    const pm = detectPackageManager(rootPath);
    const pkgScriptInfo = this.getScriptInfo(rootPath, pm);
    const pkgScriptCommand = pkgScriptInfo?.command ?? null;
    const explicitPort =
      (userOverride ? extractPortFromCommand(userOverride) : undefined) ??
      (pkgScriptInfo ? extractPortFromCommand(pkgScriptInfo.rawScript) : undefined);
    const liveServerPort = this.getConfiguredPort();

    switch (type) {
      case 'static-html': {
        const activeFile = this.getActiveHtmlFile(rootPath) || 'index.html';
        return {
          command: userOverride || '',
          label: 'Live Server',
          cwd: rootPath,
          port: explicitPort ?? liveServerPort,
          autoOpen: true,
          activeFile,
          useBuiltInServer: !userOverride,
        };
      }

      case 'react-vite':
      case 'vue-vite':
      case 'svelte':
      case 'astro':
        return {
          command: userOverride || pkgScriptCommand || runScriptCommand(pm, 'dev'),
          label: 'Vite Dev Server',
          cwd: rootPath,
          port: explicitPort ?? 5173,
          autoOpen: true,
        };

      case 'react-cra':
        return {
          command: userOverride || pkgScriptCommand || runScriptCommand(pm, 'start'),
          label: 'React Dev Server',
          cwd: rootPath,
          port: explicitPort ?? 3000,
          autoOpen: false, // CRA auto-opens by default
        };

      case 'nextjs':
        return {
          command: userOverride || runScriptCommand(pm, 'dev'),
          label: 'Next.js Dev Server',
          cwd: rootPath,
          port: explicitPort ?? 3000,
          autoOpen: true,
        };

      case 'nuxtjs':
        return {
          command: userOverride || pkgScriptCommand || runScriptCommand(pm, 'dev'),
          label: 'Nuxt Dev Server',
          cwd: rootPath,
          port: explicitPort ?? 3000,
          autoOpen: true,
        };

      case 'vue-cli':
        return {
          command: userOverride || pkgScriptCommand || runScriptCommand(pm, 'serve'),
          label: 'Vue CLI Dev Server',
          cwd: rootPath,
          port: explicitPort ?? 8080,
          autoOpen: true,
        };

      case 'angular':
        return {
          command: userOverride || pkgScriptCommand || runScriptCommand(pm, 'start'),
          label: 'Angular Dev Server',
          cwd: rootPath,
          port: explicitPort ?? 4200,
          autoOpen: true,
        };

      case 'remix':
        return {
          command: userOverride || pkgScriptCommand || runScriptCommand(pm, 'dev'),
          label: 'Remix Dev Server',
          cwd: rootPath,
          port: explicitPort ?? 3000,
          autoOpen: true,
        };

      case 'node-backend':
      case 'express':
      case 'fastify':
        return {
          command: userOverride || this.getNodeBackendCommand(rootPath, pm),
          label: 'Node.js Server',
          cwd: rootPath,
          port: explicitPort ?? 3000,
          autoOpen: true,
        };

      case 'nestjs':
        return {
          command: userOverride || pkgScriptCommand || runScriptCommand(pm, 'start:dev'),
          label: 'NestJS Dev Server',
          cwd: rootPath,
          port: explicitPort ?? 3000,
          autoOpen: true,
        };

      case 'python-flask':
        return {
          command: userOverride || this.getPythonActivationCommand(rootPath, this.getFlaskCommand(rootPath)),
          label: 'Flask Server',
          cwd: rootPath,
          port: explicitPort ?? 5000,
          autoOpen: true,
        };

      case 'python-django': {
        const py = this.getPythonBin();
        return {
          command: userOverride || this.getPythonActivationCommand(rootPath, `${py} manage.py runserver`),
          label: 'Django Server',
          cwd: rootPath,
          port: explicitPort ?? 8000,
          autoOpen: true,
        };
      }

      case 'python-fastapi':
        return {
          command: userOverride || this.getPythonActivationCommand(rootPath, this.getFastAPICommand(rootPath)),
          label: 'FastAPI Server',
          cwd: rootPath,
          port: explicitPort ?? 8000,
          autoOpen: true,
        };

      case 'python-generic':
        return {
          command: userOverride || this.getPythonActivationCommand(rootPath, this.getPythonCommand(rootPath)),
          label: 'Python App',
          cwd: rootPath,
          autoOpen: false,
        };

      case 'unknown':
      default:
        return this.getFallbackCommand(rootPath, pm, liveServerPort, userOverride);
    }
  }

  private getFullstackConfig(project: ProjectInfo): RunConfig {
    const frontendType = this.detectSubprojectType(project.frontendPath!);
    const backendType = this.detectSubprojectType(project.backendPath!);

    return {
      frontend: this.getCommand(frontendType, project.frontendPath!),
      backend: this.getCommand(backendType, project.backendPath!),
    };
  }

  private detectSubprojectType(projectPath: string): ProjectType {
    const pkgPath = path.join(projectPath, 'package.json');

    if (fs.existsSync(pkgPath)) {
      try {
        const content = fs.readFileSync(pkgPath, 'utf-8');
        const pkg = JSON.parse(content);
        const deps = { ...pkg.dependencies, ...pkg.devDependencies };

        if (deps['next']) { return 'nextjs'; }
        if (deps['react'] && deps['vite']) { return 'react-vite'; }
        if (deps['react']) { return 'react-cra'; }
        if (deps['vue'] && deps['vite']) { return 'vue-vite'; }
        if (deps['vue']) { return 'vue-cli'; }
        if (deps['express']) { return 'express'; }
        if (deps['fastify']) { return 'fastify'; }
        if (deps['@nestjs/core']) { return 'nestjs'; }
      } catch {
        // Ignore parse errors
      }
    }

    if (fs.existsSync(path.join(projectPath, 'requirements.txt')) ||
        fs.existsSync(path.join(projectPath, 'main.py'))) {
      if (fs.existsSync(path.join(projectPath, 'manage.py'))) {
        return 'python-django';
      }

      const mainPy = path.join(projectPath, 'main.py');
      if (fs.existsSync(mainPy)) {
        const content = fs.readFileSync(mainPy, 'utf-8');
        if (content.includes('FastAPI')) { return 'python-fastapi'; }
        if (content.includes('Flask')) { return 'python-flask'; }
      }

      return 'python-generic';
    }

    return 'node-backend';
  }

  private getScriptInfo(
    rootPath: string,
    pm: PackageManager
  ): { command: string; rawScript: string } | null {
    const pkgPath = path.join(rootPath, 'package.json');
    if (!fs.existsSync(pkgPath)) {
      return null;
    }

    try {
      const content = fs.readFileSync(pkgPath, 'utf-8');
      const pkg: PackageJson = JSON.parse(content);
      const scripts = pkg.scripts || {};
      const devCommands = ['dev', 'start:dev', 'serve', 'start'];

      for (const cmd of devCommands) {
        if (scripts[cmd]) {
          return { command: runScriptCommand(pm, cmd), rawScript: scripts[cmd] };
        }
      }
    } catch {
      // Ignore errors
    }

    return null;
  }

  private getNodeBackendCommand(rootPath: string, pm: PackageManager): string {
    const scriptInfo = this.getScriptInfo(rootPath, pm);
    if (scriptInfo) {
      return scriptInfo.command;
    }

    const entryFiles = ['server.js', 'app.js', 'index.js', 'src/index.js', 'src/server.js'];
    for (const file of entryFiles) {
      if (fs.existsSync(path.join(rootPath, file))) {
        return `node ${file}`;
      }
    }

    const tsEntryFiles = ['server.ts', 'app.ts', 'index.ts', 'src/index.ts', 'src/server.ts'];
    for (const file of tsEntryFiles) {
      if (fs.existsSync(path.join(rootPath, file))) {
        return `npx -y ts-node ${file}`;
      }
    }

    return runScriptCommand(pm, 'start');
  }

  private getPythonBin(): string {
    return os.platform() === 'win32' ? 'python' : 'python3';
  }

  private detectVirtualEnv(rootPath: string): { type: 'venv' | 'conda'; path: string } | null {
    const venvDirs = ['venv', '.venv', 'env', 'virtualenv', '.virtualenv'];

    for (const dir of venvDirs) {
      const venvPath = path.join(rootPath, dir);
      if (fs.existsSync(venvPath)) {
        const unixActivate = path.join(venvPath, 'bin', 'activate');
        const winActivate = path.join(venvPath, 'Scripts', 'activate.bat');

        if (fs.existsSync(unixActivate) || fs.existsSync(winActivate)) {
          return { type: 'venv', path: venvPath };
        }
      }
    }

    if (fs.existsSync(path.join(rootPath, 'environment.yml')) ||
        fs.existsSync(path.join(rootPath, 'environment.yaml')) ||
        fs.existsSync(path.join(rootPath, 'conda.yml')) ||
        fs.existsSync(path.join(rootPath, 'conda.yaml'))) {
      return { type: 'conda', path: rootPath };
    }

    return null;
  }

  private getVenvActivationCommand(venvPath: string): { cmd: string; separator: string } {
    const platform = os.platform();
    const venvName = path.basename(venvPath);

    if (platform === 'win32') {
      const shell = (vscode.env.shell || '').toLowerCase();
      if (shell.includes('powershell') || shell.includes('pwsh')) {
        return { cmd: `& "./${venvName}/Scripts/Activate.ps1"`, separator: '; ' };
      }
      return { cmd: `${venvName}\\Scripts\\activate`, separator: ' && ' };
    }
    return { cmd: `source "${venvName}/bin/activate"`, separator: ' && ' };
  }

  private getCondaActivationCommand(rootPath: string): string | null {
    const envFiles = ['environment.yml', 'environment.yaml', 'conda.yml', 'conda.yaml'];

    for (const file of envFiles) {
      const filePath = path.join(rootPath, file);
      if (fs.existsSync(filePath)) {
        try {
          const content = fs.readFileSync(filePath, 'utf-8');
          const nameMatch = content.match(/^name:\s*(.+)$/m);
          if (nameMatch) {
            return `conda activate ${nameMatch[1].trim()}`;
          }
        } catch {
          // Ignore errors
        }
      }
    }

    return null;
  }

  private getPythonActivationCommand(rootPath: string, pythonCommand: string): string {
    const venvInfo = this.detectVirtualEnv(rootPath);
    if (!venvInfo) {
      return pythonCommand;
    }

    if (venvInfo.type === 'venv') {
      const { cmd, separator } = this.getVenvActivationCommand(venvInfo.path);
      return `${cmd}${separator}${pythonCommand}`;
    }

    const condaActivate = this.getCondaActivationCommand(rootPath);
    return condaActivate ? `${condaActivate} && ${pythonCommand}` : pythonCommand;
  }

  private getFlaskCommand(rootPath: string): string {
    if (fs.existsSync(path.join(rootPath, 'app.py'))) {
      return 'flask run --debug';
    }
    if (fs.existsSync(path.join(rootPath, 'wsgi.py'))) {
      return 'flask --app wsgi run --debug';
    }
    return `${this.getPythonBin()} -m flask run --debug`;
  }

  private getFastAPICommand(rootPath: string): string {
    if (fs.existsSync(path.join(rootPath, 'app', 'main.py'))) {
      return 'uvicorn app.main:app --reload';
    }
    return 'uvicorn main:app --reload';
  }

  private getPythonCommand(rootPath: string): string {
    const py = this.getPythonBin();
    const entryFiles = ['main.py', 'app.py', 'run.py', 'server.py'];

    for (const file of entryFiles) {
      if (fs.existsSync(path.join(rootPath, file))) {
        return `${py} ${file}`;
      }
    }

    return `${py} main.py`;
  }

  private getFallbackCommand(
    rootPath: string,
    pm: PackageManager,
    liveServerPort: number,
    userOverride?: string
  ): CommandConfig {
    if (userOverride) {
      return { command: userOverride, label: 'Custom Command', cwd: rootPath };
    }

    const pkgScript = this.getScriptInfo(rootPath, pm);
    if (pkgScript) {
      return {
        command: pkgScript.command,
        label: 'Dev Server',
        cwd: rootPath,
        port: extractPortFromCommand(pkgScript.rawScript),
      };
    }

    if (fs.existsSync(path.join(rootPath, 'index.html'))) {
      const activeFile = this.getActiveHtmlFile(rootPath) || 'index.html';
      return {
        command: '',
        label: 'Live Server',
        cwd: rootPath,
        port: liveServerPort,
        autoOpen: true,
        activeFile,
        useBuiltInServer: true,
      };
    }

    if (fs.existsSync(path.join(rootPath, 'main.py'))) {
      return {
        command: this.getPythonActivationCommand(rootPath, `${this.getPythonBin()} main.py`),
        label: 'Python',
        cwd: rootPath,
      };
    }

    return {
      command: 'echo "WorldNote Launch: Could not detect project type. Please configure manually."',
      label: 'Unknown',
      cwd: rootPath,
    };
  }
}
