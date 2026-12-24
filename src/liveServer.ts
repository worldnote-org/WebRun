/**
 * WorldNote Launch - Live Server
 * Custom live server with auto-refresh for static HTML projects
 */

import * as vscode from 'vscode';
import * as http from 'http';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import type { Duplex } from 'stream';

const MAX_PORT_RETRIES = 20;
const RELOAD_DEBOUNCE_MS = 150;

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.eot': 'application/vnd.ms-fontobject',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
};

// Script to inject for live reload
const LIVE_RELOAD_SCRIPT = `
<script>
  (function() {
    var ws = new WebSocket('ws://' + location.host + '/__webrun_ws');
    ws.onmessage = function(event) {
      if (event.data === 'reload') {
        location.reload();
      }
    };
  })();
</script>
`;

/**
 * Resolve a requested URL path safely inside rootPath.
 * Returns null if the path escapes rootPath or is malformed.
 */
export function resolveSafePath(rootPath: string, rawUrl: string): string | null {
  const urlWithoutQuery = rawUrl.split('?')[0];
  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(urlWithoutQuery);
  } catch {
    return null;
  }

  const normalizedUrl = decodedPath === '/' ? '/index.html' : decodedPath;
  const relativeRequest = normalizedUrl.replace(/\\/g, '/').replace(/^\/+/, '');
  const resolvedRoot = path.resolve(rootPath);
  const resolvedFile = path.resolve(resolvedRoot, relativeRequest);
  const rel = path.relative(resolvedRoot, resolvedFile);

  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return null;
  }
  return resolvedFile;
}

export class LiveServer {
  private server: http.Server | null = null;
  private wsClients: Set<Duplex> = new Set();
  private rootPath: string;
  private port: number;
  private fileWatcher: vscode.FileSystemWatcher | null = null;
  private reloadTimer: NodeJS.Timeout | undefined;
  private isRunning: boolean = false;

  constructor(rootPath: string, port: number = 5500) {
    this.rootPath = path.resolve(rootPath);
    this.port = port;
  }

  /**
   * Start the live server on loopback, retrying subsequent ports on EADDRINUSE.
   */
  async start(activeFile?: string): Promise<string> {
    if (this.isRunning) {
      await this.stop();
    }

    const basePort = this.port;
    let lastError: unknown;

    for (let attempt = 0; attempt <= MAX_PORT_RETRIES; attempt++) {
      const candidatePort = basePort + attempt;
      try {
        await this.listenOnPort(candidatePort);
        this.port = candidatePort;
        this.isRunning = true;
        this.setupFileWatcher();

        const file = (activeFile || 'index.html').replace(/\\/g, '/').replace(/^\/+/, '');
        return `http://127.0.0.1:${this.port}/${file}`;
      } catch (err) {
        const nodeErr = err as NodeJS.ErrnoException;
        if (nodeErr.code === 'EADDRINUSE' && attempt < MAX_PORT_RETRIES) {
          lastError = err;
          continue;
        }
        throw err;
      }
    }

    throw lastError ?? new Error(`No available port found starting at ${basePort}`);
  }

  private listenOnPort(port: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => {
        this.handleRequest(req, res);
      });

      server.on('upgrade', (request, socket) => {
        if (request.url === '/__webrun_ws') {
          this.handleWebSocketUpgrade(request, socket);
        } else {
          socket.destroy();
        }
      });

      const onError = (err: Error) => {
        server.close();
        reject(err);
      };

      server.once('error', onError);
      server.listen(port, '127.0.0.1', () => {
        server.removeListener('error', onError);
        this.server = server;
        resolve();
      });
    });
  }

  /**
   * Handle HTTP requests
   */
  private handleRequest(req: http.IncomingMessage, res: http.ServerResponse): void {
    const filePath = resolveSafePath(this.rootPath, req.url || '/');
    if (!filePath) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    fs.stat(filePath, (err, stats) => {
      if (!err && stats.isDirectory()) {
        const indexPath = path.join(filePath, 'index.html');
        fs.stat(indexPath, (err2, stats2) => {
          if (!err2 && stats2.isFile()) {
            this.serveFile(indexPath, res);
          } else {
            res.writeHead(404);
            res.end('Not Found');
          }
        });
        return;
      }

      if (err || !stats.isFile()) {
        const htmlPath = filePath + '.html';
        fs.stat(htmlPath, (err2, stats2) => {
          if (!err2 && stats2.isFile()) {
            this.serveFile(htmlPath, res);
          } else {
            res.writeHead(404);
            res.end('Not Found');
          }
        });
        return;
      }

      this.serveFile(filePath, res);
    });
  }

  /**
   * Serve a file with appropriate MIME type
   */
  private serveFile(filePath: string, res: http.ServerResponse): void {
    const ext = path.extname(filePath).toLowerCase();
    const mimeType = MIME_TYPES[ext] || 'application/octet-stream';

    fs.readFile(filePath, (err, data) => {
      if (err) {
        res.writeHead(500);
        res.end('Internal Server Error');
        return;
      }

      if (ext === '.html' || ext === '.htm') {
        let html = data.toString();
        if (/<\/body>/i.test(html)) {
          html = html.replace(/<\/body>/i, LIVE_RELOAD_SCRIPT + '</body>');
        } else {
          html += LIVE_RELOAD_SCRIPT;
        }
        res.writeHead(200, {
          'Content-Type': mimeType,
          'Cache-Control': 'no-cache, no-store, must-revalidate',
        });
        res.end(html);
      } else {
        res.writeHead(200, {
          'Content-Type': mimeType,
          'Cache-Control': 'no-cache',
        });
        res.end(data);
      }
    });
  }

  /**
   * Handle WebSocket upgrade for live reload
   */
  private handleWebSocketUpgrade(request: http.IncomingMessage, socket: Duplex): void {
    const key = request.headers['sec-websocket-key'];
    if (typeof key !== 'string' || key.length === 0) {
      socket.destroy();
      return;
    }

    const acceptKey = this.generateAcceptKey(key);
    const responseHeaders = [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${acceptKey}`,
      '',
      '',
    ].join('\r\n');

    socket.write(responseHeaders);
    this.wsClients.add(socket);

    socket.on('close', () => {
      this.wsClients.delete(socket);
    });

    socket.on('error', () => {
      this.wsClients.delete(socket);
    });
  }

  private generateAcceptKey(key: string): string {
    const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
    return crypto.createHash('sha1').update(key + GUID).digest('base64');
  }

  private sendReload(): void {
    const frame = this.createWebSocketFrame('reload');
    for (const client of this.wsClients) {
      try {
        client.write(frame);
      } catch {
        this.wsClients.delete(client);
      }
    }
  }

  private createWebSocketFrame(message: string): Buffer {
    const payload = Buffer.from(message);
    const length = payload.length;

    let frame: Buffer;
    if (length < 126) {
      frame = Buffer.alloc(2 + length);
      frame[0] = 0x81;
      frame[1] = length;
      payload.copy(frame, 2);
    } else if (length < 65536) {
      frame = Buffer.alloc(4 + length);
      frame[0] = 0x81;
      frame[1] = 126;
      frame[2] = (length >> 8) & 0xff;
      frame[3] = length & 0xff;
      payload.copy(frame, 4);
    } else {
      frame = Buffer.alloc(10 + length);
      frame[0] = 0x81;
      frame[1] = 127;
      frame.writeUInt32BE(0, 2);
      frame.writeUInt32BE(length, 6);
      payload.copy(frame, 10);
    }

    return frame;
  }

  private setupFileWatcher(): void {
    const pattern = new vscode.RelativePattern(this.rootPath, '**/*.{html,css,js,htm,json}');
    this.fileWatcher = vscode.workspace.createFileSystemWatcher(pattern);

    const scheduleReload = (uri: vscode.Uri) => {
      if (uri.fsPath.includes(`${path.sep}node_modules${path.sep}`) ||
          uri.fsPath.includes(`${path.sep}.git${path.sep}`)) {
        return;
      }
      if (this.reloadTimer) {
        clearTimeout(this.reloadTimer);
      }
      this.reloadTimer = setTimeout(() => {
        this.sendReload();
      }, RELOAD_DEBOUNCE_MS);
    };

    this.fileWatcher.onDidChange(scheduleReload);
    this.fileWatcher.onDidCreate(scheduleReload);
    this.fileWatcher.onDidDelete(scheduleReload);
  }

  async stop(): Promise<void> {
    if (this.reloadTimer) {
      clearTimeout(this.reloadTimer);
      this.reloadTimer = undefined;
    }

    if (this.fileWatcher) {
      this.fileWatcher.dispose();
      this.fileWatcher = null;
    }

    for (const client of this.wsClients) {
      try {
        client.destroy();
      } catch {
        // Ignore
      }
    }
    this.wsClients.clear();

    const server = this.server;
    this.server = null;
    this.isRunning = false;

    if (!server) {
      return;
    }

    return new Promise((resolve) => {
      server.close(() => resolve());
    });
  }

  get running(): boolean {
    return this.isRunning;
  }

  get currentPort(): number {
    return this.port;
  }
}
