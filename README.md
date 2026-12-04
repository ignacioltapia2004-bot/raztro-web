# raztro-web
### Rutas GPS y rutas comunitarias

En **Correr → Elegir tiempo**, las sugerencias privadas se calculan solo a partir
de carreras GPS guardadas y continuas. Los recorridos repetidos aparecen primero;
las repeticiones son personales, no un ranking de la comunidad.

La publicación voluntaria requiere aplicar [la migración de rutas comunitarias](supabase/raztro-community-routes.sql)
en el SQL Editor del proyecto Supabase, después de la base de RAZTRO.
Con dos cuentas de prueba, sincroniza una carrera GPS de prueba, revisa el tramo
recortado sin publicarlo, confirma la publicación, comprueba que aparezca a la otra
cuenta en el área del mapa y finalmente retírala desde el resumen de la carrera.
Si la migración no está activa, las rutas propias siguen funcionando y se
ocultan los controles comunitarios. No hay un ranking público de popularidad.
