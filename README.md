# WorldNote Launch

Start your project's development server directly in VS Code. WorldNote Launch detects supported frameworks, uses the appropriate package manager, and starts static sites or full-stack apps from one place.

[Install from VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=worldnote.worldnote-launch) · [Report an issue](https://github.com/worldnote-org/worldnote-launch/issues) · [WorldNote](https://worldnote.in)

```bash
code --install-extension worldnote.worldnote-launch
```

> **WorldNote migration:** WorldNote Launch (formerly WebRun) is maintained by [WorldNote](https://worldnote.in). The WorldNote edition uses the extension ID `worldnote.worldnote-launch`, replacing [`codewithmishu.webrun`](https://marketplace.visualstudio.com/items?itemName=codewithmishu.webrun). [Install the WorldNote edition](https://marketplace.visualstudio.com/items?itemName=worldnote.worldnote-launch). When installing the WorldNote edition, disable or uninstall the legacy extension to avoid duplicate commands. Existing settings keys are retained; extension-specific stored state may require migration.


**One-click development server for supported project types.**

WorldNote Launch automatically detects your project type and runs the appropriate development server with a single click. No more remembering commands or switching between terminals.

![WorldNote Launch](images/icon.png)

### When to use WorldNote Launch

- Preview static HTML, CSS and JavaScript with live reload.
- Start supported frontend or backend frameworks without memorizing every project command.
- Launch frontend and backend servers in separate terminals for detected full-stack projects.
- Use lockfile-aware package managers and the built-in browser preview where supported.

## ✨ Features

### 🔍 Auto-Detection
WorldNote Launch intelligently scans your workspace to detect:
- **package.json** - Dependencies and scripts
- **Config files** - vite.config, next.config, angular.json, etc.
- **Folder structure** - Fullstack project layouts
- **Python files** - requirements.txt, manage.py, main.py

### 🎯 Supported Project Types

| Category | Frameworks |
|----------|-----------|
| **Frontend** | React (Vite/CRA), Vue (Vite/CLI), Next.js, Nuxt.js, Angular, Svelte, Astro, Remix |
| **Backend (Node.js)** | Express.js, Fastify, NestJS, Generic Node.js |
| **Backend (Python)** | Flask, Django, FastAPI |
| **Static** | Plain HTML/CSS/JS |
| **Fullstack** | Auto-detects frontend + backend folders |

### 🎮 One-Click Controls

- **▶️ Play Button** - Status bar button to start dev server
- **⏹️ Stop Button** - Stop running servers
- **🔄 Restart** - Click play again to restart
- **📦 Project Info** - See detected project type

### ⌨️ Keyboard Shortcuts

| Action | Windows/Linux | Mac |
|--------|--------------|-----|
| Start Server | `Ctrl+Alt+R` | `Cmd+Alt+R` |
| Stop Server | `Ctrl+Alt+S` | `Cmd+Alt+S` |
| Restart | `Ctrl+Shift+Alt+R` | `Cmd+Shift+Alt+R` |

## 📦 Installation

### From VS Code Marketplace
1. Open VS Code
2. Go to Extensions (`Ctrl+Shift+X`)
3. Search for "WorldNote Launch"
4. Click Install

### From VSIX File
1. Download the `.vsix` file
2. Open VS Code
3. Run command: `Extensions: Install from VSIX...`
4. Select the downloaded file

## 🚀 Usage

1. **Open a project folder** in VS Code
2. WorldNote Launch automatically detects the project type
3. Click the **▶️ WorldNote Launch** button in the status bar
4. Your dev server starts in the integrated terminal!

### Command Palette Commands

- `WorldNote Launch: Start Dev Server` - Start the development server
- `WorldNote Launch: Stop Server` - Stop running servers
- `WorldNote Launch: Restart Server` - Restart the server
- `WorldNote Launch: Detect Project Type` - Re-scan the workspace
- `WorldNote Launch: Show Project Info` - View detected project details
- `WorldNote Launch: Select Project Type Manually` - Override auto-detection

## ⚙️ Configuration

Add these settings to your VS Code settings:

```json
{
  "webrun.liveServerPort": 5500,
  "webrun.openIn": "external",
  "webrun.autoDetect": true,
  "webrun.showStatusBar": true,
  "webrun.customCommands": {
    "react-vite": "npm run dev -- --port 3000",
    "nextjs": "npm run dev -- -p 4000"
  }
}
```

### Settings Reference

| Setting | Default | Description |
|---------|---------|-------------|
| `webrun.liveServerPort` | `5500` | Port for static HTML live server |
| `webrun.openIn` | `"external"` | Where to open running apps (`"external"`, `"simpleBrowser"`, or `"none"`) |
| `webrun.autoDetect` | `true` | Auto-detect on workspace open |
| `webrun.showStatusBar` | `true` | Show status bar button |
| `webrun.customCommands` | `{}` | Custom commands per project type |

## 🔧 How Detection Works

### Detection Priority

1. **package.json dependencies** - Most reliable
2. **Config files** - vite.config.js, next.config.js, etc.
3. **Python files** - requirements.txt, manage.py
4. **Entry files** - server.js, app.py, index.html
5. **Folder structure** - frontend/backend, client/server

### Command Mapping

| Project Type | Default Command |
|-------------|-----------------|
| Static HTML | Built-in Live Server (auto-reload, port `5500`) |
| React/Vue/Svelte (Vite) | `<pm> run dev` |
| Create React App | `<pm> start` |
| Next.js | `<pm> run dev` |
| Angular | `<pm> start` |
| Vue CLI | `<pm> run serve` |
| Node.js Backend | `<pm> run dev` or `<pm> start` |
| NestJS | `<pm> run start:dev` |
| Flask | `flask run --debug` |
| Django | `python manage.py runserver` |
| FastAPI | `uvicorn main:app --reload` |

*(Package manager `<pm>` is auto-detected from `pnpm-lock.yaml`, `yarn.lock`, `bun.lock`/`bun.lockb`, or falls back to `npm`.)*

### Fullstack Projects

WorldNote Launch detects common fullstack structures:
- `frontend/` + `backend/`
- `client/` + `server/`
- `web/` + `api/`
- `packages/web/` + `packages/api/`

Both servers start in separate terminals!

## 🤝 Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## 🙏 Acknowledgments

- Inspired by [Live Server](https://marketplace.visualstudio.com/items?itemName=ritwickdey.LiveServer)
- Built with [VS Code Extension API](https://code.visualstudio.com/api)

---

**Made with ❤️ for developers who just want to run their code!**

## More WorldNote developer tools

- [WorldNote Commit](https://marketplace.visualstudio.com/items?itemName=worldnote.worldnote-commit)
- [WorldNote Theme](https://marketplace.visualstudio.com/items?itemName=worldnote.worldnote-theme)
- [WorldNote Tunnel](https://marketplace.visualstudio.com/items?itemName=worldnote.worldnote-tunnel)
