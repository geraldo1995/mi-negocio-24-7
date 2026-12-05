# Mi Negocio 24/7

Plataforma SaaS sencilla para pequeños negocios y emprendedores en República
Dominicana: clientes, ventas, gastos, ganancias y suscripción mensual de
**RD$1,490 / 30 días**. Todo en español, precios en pesos dominicanos (RD$).

## Funciones

- **Portada pública**: beneficios, funciones, precio, preguntas frecuentes y
  formulario de contacto/soporte (los mensajes se guardan y el propietario los lee).
- **Negocios**: registro e inicio de sesión, panel con ventas/gastos/ganancia del
  mes, clientes con buscador e historial de compras, ventas, gastos, suscripción
  con fecha de vencimiento y perfil editable.
- **Aislamiento estricto**: cada negocio solo ve y modifica sus propios datos.
- **Suscripción**: al vencer, el negocio queda en modo solo lectura hasta renovar.
- **Propietario fundador**: panel exclusivo con todos los negocios, cuentas
  activas, suscripciones vencidas, activar/suspender cuentas, estadísticas,
  cambio de precio del plan, ingresos confirmados, mensajes de soporte, registro
  de acciones administrativas y descarga de copia de seguridad JSON.
- **Propiedad**: se reclama una sola vez con un código de activación generado
  por el servidor (nunca está escrito en el código). Nadie más puede convertirse
  en propietario.
- **Pagos**: NO se simulan pagos. El pago con tarjeta está **en preparación**
  hasta conectar una pasarela real. El propietario registra manualmente los pagos
  confirmados (transferencia o efectivo verificado) y eso extiende la suscripción
  30 días.

## Tecnología

Node.js 22 · Express · SQLite integrada de Node (`node:sqlite`, sin módulos
nativos) · Frontend vanilla (HTML/CSS/JS) responsive para iPhone, tablet y
computadora. Sin servicios externos.

## Arrancar en local

```bash
cp .env.example .env
# Edita .env y pon una SESSION_SECRET larga y aleatoria
npm install
npm start
# Abre http://localhost:3000
```

La base de datos se crea vacía al arrancar (`mi-negocio-24-7.db`).

## Despliegue en Railway

1. Sube este código a un repositorio de GitHub.
2. En [Railway](https://railway.app) crea un proyecto nuevo → **Deploy from GitHub Repo** y elige el repositorio.
3. Railway detecta el proyecto Node y ejecuta `npm start` (ver `railway.json`).
4. En **Variables** del servicio define:
   - `SESSION_SECRET` = una clave larga y aleatoria (obligatoria).
   - `NODE_ENV` = `production`
5. **Persistencia de la base de datos (importante)**: SQLite vive en un archivo.
   Crea un **Volume** en Railway (por ejemplo montado en `/data`) y define
   `DATABASE_PATH=/data/mi-negocio-24-7.db`. Sin volumen, los datos se pierden
   en cada redespliegue.
6. En **Settings → Networking** genera el dominio público (HTTPS). Esa es la
   dirección pública de la aplicación.
7. (Opcional) Conecta tu dominio propio en el mismo panel de Networking.

## Reclamar la propiedad (fundador)

1. Crea tu cuenta desde la página de registro.
2. Entra a **Perfil → Reclamar propiedad (fundador)**.
3. Pulsa **Generar mi código de activación** y **guárdalo en un lugar seguro**:
   se genera una sola vez y no se vuelve a mostrar.
4. Introduce el código y pulsa **Reclamar propiedad**.

Solo la primera reclamación con el código correcto funciona. Un segundo intento,
de cualquier cuenta, es rechazado.

## Pruebas

Ver `TESTS.md` con las pruebas locales realizadas y sus resultados.

## Seguridad

- Contraseñas con `scrypt` (salt aleatorio por usuario).
- Sesiones con cookie `httpOnly` firmada con HMAC y `SESSION_SECRET`.
- Permisos validados en el servidor en cada ruta (negocio, propietario,
  suscripción activa).
- Registro de acciones administrativas en la tabla `audit_log`.
- Las copias de seguridad JSON nunca incluyen contraseñas ni el hash del código
  de activación.
