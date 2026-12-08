# Nexo — Guía de Instalación, Arquitectura y Compilación a Instalador EXE (Windows 10 / 11)

## 1. Arquitectura del Proyecto
- **Frontend de Escritorio**: React 19 + TypeScript + Tailwind CSS v4 + Web Crypto API (E2EE ECDH P-256 + AES-GCM) + WebRTC (Llamadas de voz, video y compartir pantalla).
- **Backend Real**: Express 4 + WebSockets (`ws`) en tiempo real + Base de datos SQLite (`node:sqlite` con modo WAL en `data/nexo.db`) + Almacenamiento seguro de archivos en `uploads/`.
- **Empaquetado Windows (.exe)**: Electron + `electron-builder` (instalador NSIS compatible con Windows 10 y Windows 11 en x64 y x86).

## 2. Requisitos Previos en Windows 10 / Windows 11
1. Instalar **Node.js 22 LTS** o superior (incluye `node:sqlite` nativo sin necesidad de compiladores C++).
2. Configurar variables de entorno opcionales en `.env`:
   - `PORT=3000`
   - `GEMINI_API_KEY=...` (opcional, habilita traducción de mensajes en tiempo real)
   - `NEXO_MAX_UPLOAD_MB=25`

## 3. Instalación y Ejecución en Desarrollo
```bash
npm install
npm run test
npm run dev
```
La aplicación estará disponible en `http://localhost:3000`.

## 4. Compilación del Instalador `.exe` para Windows 10 / 11
1. Instala las herramientas de escritorio como dependencias de desarrollo:
   ```bash
   npm install -D electron electron-builder
   ```
2. Actualiza `"main": "electron/main.cjs"` en `package.json`.
3. Ejecuta la compilación del frontend y el empaquetado NSIS:
   ```bash
   npm run build
   npx electron-builder --win nsis --config electron-builder.yml
   ```
4. El instalador final `Nexo Setup 1.0.0.exe` se generará dentro de la carpeta `release/`.
