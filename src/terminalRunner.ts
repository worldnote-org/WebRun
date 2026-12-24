/**
 * WorldNote Launch - Terminal Runner
 * Manages terminal creation, reuse, command execution, and port readiness polling
 */

import * as vscode from 'vscode';
import * as net from 'net';
import { CommandConfig, RunConfig } from './types';
import { LiveServer } from './liveServer';

const TERMINAL_NAME = 'WorldNote Launch';
const TERMINAL_NAME_FRONTEND = 'WorldNote Launch: Frontend';
const TERMINAL_NAME_BACKEND = 'WorldNote Launch: Backend';

/**
 * Poll localhost on `port` until a TCP connection succeeds or `timeoutMs` elapses.
 */
function waitForPort(port: number, timeoutMs: number, shouldAbort: () => boolean): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;

  return new Promise((resolve) => {
    const attempt = () => {
      if (shouldAbort()) {
        resolve(false);
        return;
      }

      const socket = net.createConnection({ port, host: '127.0.0.1' });
      let settled = false;

      const finish = (ok: boolean) => {
        if (settled) {
          return;
        }
        settled = true;
        socket.destroy();
        if (ok) {
          resolve(true);
        } else if (Date.now() >= deadline || shouldAbort()) {
          resolve(false);
        } else {
          setTimeout(attempt, 300);
        }
      };

      socket.once('connect', () => finish(true));
      socket.once('error', () => finish(false));
      socket.setTimeout(400, () => finish(false));
    };

    attempt();
  });
}

export class TerminalRunner {
  private terminals: Map<string, vscode.Terminal> = new Map();
  private browserOpenedForPort: Set<number> = new Set();
  private lastRunTime: number = 0;
  private runGeneration: number = 0;
  private liveServer: LiveServer | null = null;
  private static readonly MIN_RUN_INTERVAL_MS = 2000;

  constructor(
    context: vscode.ExtensionContext,
    private readonly onAllStopped?: () => void
  ) {
    const closeListener = vscode.window.onDidCloseTerminal((terminal) => {
      let removed = false;
      for (const [name, t] of this.terminals.entries()) {
        if (t === terminal) {
          this.terminals.delete(name);
          removed = true;
          break;
        }
      }
      if (removed && this.terminals.size === 0 && !this.liveServer) {
        this.onAllStopped?.();
      }
    });
    context.subscriptions.push(closeListener);
  }

  /**
   * Run the configured commands. Returns true if a run was actually started.
   */
  async run(config: RunConfig, bypassDebounce: boolean = false): Promise<boolean> {
    const now = Date.now();
    if (!bypassDebounce && now - this.lastRunTime < TerminalRunner.MIN_RUN_INTERVAL_MS) {
      return false;
    }
    this.lastRunTime = now;
    const generation = ++this.runGeneration;

    this.browserOpenedForPort.clear();

    if (config.single) {
      return this.runSingle(config.single, generation);
    }
    if (config.frontend && config.backend) {
      return this.runFullstack(config.frontend, config.backend, generation);
    }
    return false;
  }

  private async runSingle(command: CommandConfig, generation: number): Promise<boolean> {
    if (command.useBuiltInServer) {
      return this.runBuiltInServer(command);
    }

    const terminal = this.getOrCreateTerminal(TERMINAL_NAME, command.cwd);
    terminal.sendText('\x03');
    await this.delay(200);
    terminal.sendText(command.command);
    terminal.show();

    vscode.window.showInformationMessage(`WorldNote Launch: Starting ${command.label}...`);

    if (command.autoOpen && command.port) {
      const timeout = this.getServerStartTimeout(command.label);
      const port = command.port;
      const activeFile = command.activeFile;
      void waitForPort(port, timeout, () => this.runGeneration !== generation).then((ready) => {
        if (ready && this.runGeneration === generation) {
          void this.openBrowser(port, activeFile);
        }
      });
    }

    return true;
  }

  private async openUrl(url: string): Promise<void> {
    const mode = vscode.workspace.getConfiguration('webrun').get<string>('openIn', 'external');
    if (mode === 'none') {
      return;
    }
    if (mode === 'simpleBrowser') {
      await vscode.commands.executeCommand('simpleBrowser.show', url);
      return;
    }
    await vscode.env.openExternal(vscode.Uri.parse(url));
  }

  private async runBuiltInServer(command: CommandConfig): Promise<boolean> {
    if (this.liveServer) {
      await this.liveServer.stop();
      this.liveServer = null;
    }

    const rootPath = command.cwd || '';
    const server = new LiveServer(rootPath, command.port || 5500);

    try {
      const url = await server.start(command.activeFile);
      this.liveServer = server;
      vscode.window.showInformationMessage(`WorldNote Launch: Live Server running at ${url}`);
      await this.openUrl(url);
      return true;
    } catch (error) {
      await server.stop();
      vscode.window.showErrorMessage(`WorldNote Launch: Failed to start server - ${error}`);
      return false;
    }
  }

  private getServerStartTimeout(label: string): number {
    const slowStartLabels = [
      'React Dev Server',
      'Next.js Dev Server',
      'Nuxt Dev Server',
      'Vue CLI Dev Server',
      'Angular Dev Server',
      'NestJS Dev Server',
      'Remix Dev Server',
    ];

    if (slowStartLabels.some((l) => label.includes(l) || l.includes(label))) {
      return 20000;
    }
    return 10000;
  }

  private async runFullstack(
    frontend: CommandConfig,
    backend: CommandConfig,
    generation: number
  ): Promise<boolean> {
    const backendTerminal = this.getOrCreateTerminal(TERMINAL_NAME_BACKEND, backend.cwd);
    backendTerminal.sendText('\x03');
    await this.delay(200);
    backendTerminal.sendText(backend.command);

    await this.delay(300);

    const frontendTerminal = this.getOrCreateTerminal(TERMINAL_NAME_FRONTEND, frontend.cwd);
    frontendTerminal.sendText('\x03');
    await this.delay(200);
    frontendTerminal.sendText(frontend.command);
    frontendTerminal.show();

    vscode.window.showInformationMessage(
      `WorldNote Launch: Starting ${backend.label} and ${frontend.label}...`
    );

    if (frontend.autoOpen && frontend.port) {
      const timeout = this.getServerStartTimeout(frontend.label);
      const port = frontend.port;
      const activeFile = frontend.activeFile;
      void waitForPort(port, timeout, () => this.runGeneration !== generation).then((ready) => {
        if (ready && this.runGeneration === generation) {
          void this.openBrowser(port, activeFile);
        }
      });
    }

    return true;
  }

  private async openBrowser(port: number, filePath?: string): Promise<void> {
    if (this.browserOpenedForPort.has(port)) {
      return;
    }
    this.browserOpenedForPort.add(port);

    let url = `http://localhost:${port}`;
    if (filePath) {
      const posixPath = filePath.replace(/\\/g, '/');
      const normalizedPath = posixPath.startsWith('/') ? posixPath : `/${posixPath}`;
      url = `http://localhost:${port}${normalizedPath}`;
    }

    try {
      await this.openUrl(url);
    } catch (error) {
      console.error('WorldNote Launch: Failed to open browser', error);
      this.browserOpenedForPort.delete(port);
    }
  }

  async stop(): Promise<void> {
    this.runGeneration++;

    if (this.liveServer) {
      await this.liveServer.stop();
      this.liveServer = null;
    }

    for (const terminal of this.terminals.values()) {
      terminal.sendText('\x03');
    }

    this.browserOpenedForPort.clear();
    vscode.window.showInformationMessage('WorldNote Launch: Stopped all servers');
  }

  async restart(config: RunConfig): Promise<boolean> {
    await this.stop();
    await this.delay(500);
    return this.run(config, true);
  }

  private getOrCreateTerminal(name: string, cwd?: string): vscode.Terminal {
    let terminal = this.terminals.get(name);

    if (terminal && !vscode.window.terminals.includes(terminal)) {
      this.terminals.delete(name);
      terminal = undefined;
    }

    if (!terminal) {
      terminal = vscode.window.createTerminal({
        name,
        cwd,
        message: `WorldNote Launch Terminal - ${name}`,
      });
      this.terminals.set(name, terminal);
    }

    return terminal;
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  dispose(): void {
    this.runGeneration++;

    if (this.liveServer) {
      void this.liveServer.stop();
      this.liveServer = null;
    }

    for (const terminal of this.terminals.values()) {
      terminal.dispose();
    }
    this.terminals.clear();
  }
}
