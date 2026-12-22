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

Haz clic en el icono de **Tab** en la barra de Chrome para:

- **Organizar / Reorganizar**: agrupa automáticamente tus pestañas por tema y dominio dejando las carpetas cerradas (`collapsed`), enviando las no categorizadas a `OTR` (gris).
- **Crear carpetas manuales (`+ Nueva`)**: elige nombre, color nativo de Chrome y qué pestañas incluir (con buscador).
- **Editar carpetas (icono de lápiz)**: cambia nombre, color, pestañas asignadas, estado abierto/cerrado o desagrupa la carpeta (nunca cierra pestañas). Cualquier carpeta editada pasa a ser **Manual** y se protege al reorganizar o apagar.
- **Activa / Apagada**: apaga la extensión para quitar las carpetas automáticas conservando intactas tus carpetas manuales.
- **Deshacer**: revierte la última organización automática.
