# Configuración de autenticación de RAZTRO

## 1. Base de datos

Ejecuta `supabase/raztro-pages.sql` completo en el SQL Editor del proyecto Supabase de RAZTRO. La migración agrega el identificador idempotente de carrera, las políticas y RPC de la app, y `delete_own_account()`.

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
