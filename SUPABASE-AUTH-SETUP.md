# Configuración de autenticación y territorios de RAZTRO

## 1. Base de datos

Ejecuta `supabase/raztro-pages.sql` completo en el SQL Editor del proyecto Supabase de RAZTRO. La migración es repetible y deja un marcador en `raztro_schema_migrations`; agrega el identificador idempotente de carrera, las políticas/RPC de la app, los territorios publicados con límites geográficos para consultas por viewport, y `delete_own_account()`.

La migración también repara el `raztro_publish_zone()` que estaba en el script anterior con delimitadores SQL inválidos. Si ese script falló, vuelve a ejecutar el archivo completo actualizado; su transacción instala todo o revierte los cambios.

### Territorios compartidos

- Los polígonos se guardan en `shared_zones` únicamente cuando el usuario pulsa **Publicar zona**. La ruta completa sigue privada en `runs`.
- El mapa consulta `raztro_public_zones()` usando los límites visibles y la capa de otros corredores está activada al abrir la app. Los polígonos propios locales se dibujan encima de los rivales.
- `raztro_publish_recovered_zone()` permite que el dueño publique un polígono local antiguo aunque no exista una carrera remota asociada. La clave de propietario siempre sale de `auth.uid()`.
- RLS permite lectura pública y no permite escrituras directas desde el cliente. Publicar y retirar zonas se hace mediante funciones RPC autenticadas; cada usuario solo puede cambiar sus propias filas.
- La tabla se añade a Supabase Realtime cuando existe la publicación `supabase_realtime`. Si Realtime no está disponible, el mapa vuelve a consultar al mover/alejar/acercar el mapa.
- Cada registro incluye `visibility` y `schema_version`, además de un cuadro geográfico indexado. La forma se guarda como puntos JSON compatibles con la app; el cálculo de áreas complejas/disputas con PostGIS queda para una fase posterior.
- Si la conexión falla al publicar o retirar, RAZTRO guarda la acción en `raztro-zone-publication-queue-v1`, la marca como pendiente en el historial y reintenta al volver la conexión o la sesión.

### Recuperación local

La app inspecciona y versiona los almacenes conocidos `runn-club-zones-v1` (invitado) y `raztro-runs:<auth.uid()>` (cuenta). La actualización conserva esos registros, asigna un UUID a carreras antiguas que no lo tenían y verifica la escritura antes de continuar. Si encuentra registros que no puede interpretar, preserva el JSON original en `raztro-recovery-backup-v2:<clave-codificada>` y bloquea su sobrescritura.

El código histórico auditado no tiene almacén IndexedDB, por eso no se inventa una migración desde una base que la app no usó. Los datos de `localStorage` pertenecen al origen del navegador: una instalación bajo otro dominio no puede leer automáticamente el almacenamiento del dominio anterior. No desinstales ni borres los datos del navegador antes de abrir la versión nueva desde el mismo dominio. Las carreras locales se pueden importar a la cuenta; los territorios antiguos se pueden publicar desde el historial.

El service worker usa caché `7` y excluye las rutas `/auth/`, `/rest/` y `/rpc/` de `supabase.co`.

## 2. URLs de autenticación

En **Authentication → URL Configuration**:

- Define como **Site URL** el dominio canónico que esté publicado. Usa `https://raztro.online/` si ese será el dominio principal.
- En **Redirect URLs**, añade cada URL donde se publique la app:
  - `https://raztro.online/`
  - `https://raztro.app/`
  - `https://ignacioltapia2004-bot.github.io/raztro-web/` (si esta es la dirección habilitada en GitHub Pages; confirma el valor exacto en Settings → Pages).
  - `http://localhost:8000/` para pruebas locales.

La PWA envía como `redirectTo` el origen y la ruta actuales (`window.location.origin + window.location.pathname`), así que la URL debe coincidir con el despliegue que se prueba.

## 3. Proveedores OAuth

En **Authentication → Providers**, habilita Google y Apple y configura las credenciales de cada proveedor. En las consolas de Google y Apple, registra este callback de Supabase:

`https://rzoaorucysyrivjyzhlh.supabase.co/auth/v1/callback`

La URL anterior es el callback del proveedor. Las URLs de la app se registran en Redirect URLs de Supabase.
