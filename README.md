# Corrección de Jarabes · Embol Procesos

App instalable que replica la metodología de la planilla J2 y la hoja **VOLUMEN MÁX Y MÍN**.
Funciona 100 % offline, sin servidor, y se instala desde Chrome como una app normal.

*Developed by Marcelo Herrera · Helen Condori · Alfredo Mamani*

---

# ▶ Subir a GitHub e instalar en el celular

## Paso 1 · Crear la cuenta y el repositorio

1. Entrar a <https://github.com/signup> si aún no tienes cuenta.
2. Ir a <https://github.com/new>
3. **Repository name:** `correccion-jarabes`
4. Marcar **Public** *(obligatorio: con repositorio privado, GitHub Pages gratuito no publica)*
5. **Create repository**

## Paso 2 · Subir los archivos

En el repositorio recién creado, clic en **uploading an existing file**
(o **Add file → Upload files**).

Abre la carpeta `app-jarabes` en tu PC, **selecciona todo con Ctrl+A** y arrástralo a la
ventana de GitHub. Deben quedar en la **raíz** del repositorio:

```
index.html          ← debe quedar en la raíz, no dentro de una carpeta
styles.css
data.js
app.js
manifest.webmanifest
sw.js
.nojekyll           ← si el explorador no lo muestra, activa "elementos ocultos"
icons/              ← la carpeta completa
```

Abajo, clic en **Commit changes**.

> Si arrastras la carpeta `app-jarabes` entera, la app quedará en
> `usuario.github.io/correccion-jarabes/app-jarabes/` y no funcionará bien.
> Tienen que ser los archivos sueltos.

## Paso 3 · Activar GitHub Pages

1. En el repositorio: pestaña **Settings** (arriba a la derecha)
2. Menú izquierdo: **Pages**
3. **Source:** `Deploy from a branch`
4. **Branch:** `main` · carpeta `/ (root)` → **Save**

Espera 1–2 minutos y recarga. Arriba aparecerá tu dirección:

```
https://TU-USUARIO.github.io/correccion-jarabes/
```

## Paso 4 · Instalar en el celular

1. Abre **Chrome en el celular** (no otro navegador) y entra a esa dirección.
2. Menú **⋮** (arriba a la derecha) → **Agregar a la pantalla principal**
   o **Instalar aplicación**.
3. Confirmar **Instalar**.

Queda el ícono **PROCESOS** en el escritorio del celular. Al abrirlo se ve a pantalla
completa, sin barra de navegador, y **funciona sin internet**.

También aparece un botón **Instalar** rojo dentro de la app, arriba a la derecha.

**En PC:** el ícono **⊕** en la barra de direcciones de Chrome, o menú ⋮ →
*Enviar, guardar y compartir* → *Instalar página como aplicación*.

**En iPhone:** hay que usar **Safari** (Chrome en iOS no puede instalar apps) →
botón Compartir → **Agregar a pantalla de inicio**.

> HTTPS es obligatorio para instalar una app web. GitHub Pages ya lo entrega,
> por eso no funciona abriendo el archivo directamente desde la PC.

## Paso 5 · Actualizar la app más adelante

Al cambiar cualquier archivo, **sube el número de versión** en `sw.js` (línea 6):

```js
const VERSION = 'jarabes-v5';   // v4 → v5
```

Sin eso, los celulares que ya la tienen instalada seguirán usando la copia guardada.
Después sube los archivos modificados a GitHub igual que en el paso 2.

---

# Cómo se usa

## Paso 1 · Producto y unidades

Al elegirlos aparecen las especificaciones: °Brix estándar, volumen y azúcar por unidad,
días de vencimiento.

## Paso 2 · Corrección con agua

La meta del jarabe simple es **60,00 °Bx**, pero no siempre se llega. El operador escribe el
°Brix medido y la app calcula el **agua a agregar** con la misma fórmula de la columna Q
de la planilla J2:

```
Agua = L·(100−V)/V·0,9982 − L·(100−P)/P·0,9982

L = azúcar teórico del lote [Kg]   (unidades × azúcar/unidad)
V = °Brix estándar del producto
P = °Brix medido del jarabe simple
```

Verificado contra la planilla real: Coca-Cola × 80 unidades con jarabe simple a 55,10 °Bx →
**134 L de agua** (Excel: 134,24 L).

Si el °Brix medido queda por debajo del estándar del producto, la app avisa en ámbar que
**no** se debe agregar agua.

## Paso 3 · Verificación final

Muestra el volumen **mínimo, teórico y máximo** del lote (±0,5 %, igual que la hoja
VOLUMEN MÁX Y MÍN) y, al ingresar el volumen y °Brix reales, un medidor visual y el
veredicto: **LOTE CONFORME** o fuera de rango con el detalle de la desviación.

Ejemplo: Coca-Cola × 64 unidades → 19.104 / 19.200 / 19.296 L (idéntico a la hoja).

Al final del paso 3 se registra la **fecha y hora de elaboración** (viene puesta la actual) y
la app calcula el **vencimiento** = elaboración + vida útil del producto (3,5 días o 1 día
según la especificación). La tarjeta cambia de color conforme se acerca la fecha.

## Otras pestañas

- **Productos** — ficha completa y tabla de los 26 productos (solo lectura).
- **Registros** — vencimientos, alarmas, calendario e historial con exportación a
  **Excel**, **PDF** e **imagen**, más respaldo `.json`.

---

# Control de vencimientos

En la pestaña **Registros**, arriba de todo:

**Resumen** — cuántos lotes están vigentes, por vencer y vencidos.

**Switch "Alarmas en este celular"** — al activarlo, Chrome pide permiso para enviar
notificaciones. Se elige la antelación (24, 12, 8, 6, 3 o 1 hora). El botón *Probar alarma*
muestra cómo se verá el aviso.

- Al abrir la app avisa de todo lo que ya entró en la ventana de antelación.
- Mientras la app está abierta, programa el aviso exacto y otro al momento de vencer.
- Al tocar la notificación se abre directamente en la pestaña de registros.

> **Importante:** una app web solo puede lanzar alarmas propias mientras está abierta o al
> abrirla. Para avisos garantizados con la app cerrada, usa la exportación al calendario
> que está justo debajo — esa sí genera alarmas del sistema.

**Botón "Exportar al calendario"** — descarga un archivo `.ics` con un evento por lote y
**dos alarmas nativas** en cada uno: una con la antelación elegida y otra 30 minutos antes.
Cada evento lleva el producto, tanque, unidades, volumen, °Brix y operador.

Se abre con el calendario del celular, o se importa en Google Calendar
(*Configuración → Importar y exportar*) y Outlook. Una vez importado, **las alarmas suenan
aunque la app esté cerrada o desinstalada**.

**Lista de registros** — cada tarjeta se resalta según su estado: ámbar cuando se acerca el
vencimiento, rojo cuando es inminente, gris atenuado cuando ya venció. Cada una muestra el
tiempo restante y se actualiza sola cada minuto.

Las columnas **ELABORADO**, **VENCE** y **DÍAS VIDA ÚTIL** también salen en el Excel y el PDF.

### Tolerancias

°Brix ±0,30 · volumen ±0,5 %. Se ajustan en `data.js`, objeto `TOL`.

---

# Dónde se guardan los datos

Los registros quedan **en el celular o PC donde se usa la app**, no en internet.

La app intenta guardar en **IndexedDB** y, si el navegador lo tiene bloqueado (modo
incógnito, otra pestaña abierta con una versión anterior, o el archivo abierto sin
servidor), cambia automáticamente a **localStorage** sin perder nada. Si aun así fallara,
aparece un aviso rojo en pantalla con el motivo — nunca falla en silencio.

Para pasar los registros a otro equipo: **Registros → Respaldo .json** y luego
**Importar** en el otro dispositivo.

---

# Estructura

```
├── index.html               3 pantallas (Planilla · Productos · Registros)
├── styles.css               identidad Embol
├── data.js                  26 productos + tolerancias  ← valores fijos
├── app.js                   cálculos, almacenamiento, exportaciones
├── manifest.webmanifest     metadatos de instalación
├── sw.js                    service worker (modo offline)
├── .nojekyll                evita que GitHub Pages procese los archivos
└── icons/
    ├── icon-192.png             ícono de la app
    ├── icon-512.png
    ├── icon-maskable-512.png    versión recortable para Android
    ├── favicon-64.png           ícono de la pestaña
    ├── logo-header.png          logo de la cabecera
    └── logo-embol-original.png  logo original de referencia
```

## Probar en la PC antes de subir

```bash
cd app-jarabes
python -m http.server 8000
```

y abrir <http://localhost:8000>. Abrir `index.html` con doble clic **no** activa el modo
offline ni permite instalar.
