# Tab

Extensión de Google Chrome (Manifest V3) que organiza inteligentemente las pestañas abiertas en grupos nativos por dominio y temática, 100% en local y sin cerrar pestañas.

## Compilación

```bash
npm install
npm run verify
```

La versión lista para Chrome se genera en `dist/`.

## Instalación en Chrome

1. Abre `chrome://extensions/` en Google Chrome.
2. Activa el **Modo de desarrollador** (esquina superior derecha).
3. Pulsa **Cargar descomprimida** y selecciona la carpeta `dist/`.

## Uso

Haz clic en el icono de **Tab** en la barra de Chrome y pulsa **Organizar pestañas**. Puedes volver a organizar en cualquier momento o pulsar **Deshacer última organización** para revertir el último cambio. Los grupos creados manualmente se conservan intactos.
