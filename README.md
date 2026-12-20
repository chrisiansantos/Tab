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

Haz clic en el icono de **Tab** en la barra de Chrome y pulsa **Organizar pestañas**. Puedes volver a organizar en cualquier momento, pulsar **Deshacer última organización** para revertir el último cambio o usar el interruptor **Activa / Apagada** en la esquina superior para habilitar o deshabilitar la extensión (al apagarla se quitan los grupos creados por Tab conservando los manuales y sin cerrar ninguna pestaña).
