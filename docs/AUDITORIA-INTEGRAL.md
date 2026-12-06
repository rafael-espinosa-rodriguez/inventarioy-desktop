# Auditoría integral — InventarioY Desktop

**Fecha:** 2026-12-06  
**Alcance:** funcional, lógica/datos, UX/UI, diseño, arquitectura, seguridad, rendimiento y entrega.  
**Versión auditada:** `package.json` 1.0.0 (código actual).  
**Versión propuesta:** **2.0.0**.  
**Benchmark:** AxisPOS, Lightspeed, Square POS, Odoo POS.

> Esta auditoría es de solo lectura. No se modificó código, instalador ni entregas.

## 1. Resumen ejecutivo

InventarioY tiene una base funcional amplia y poco común para un POS local: inventario, tránsito, recetas, comandas, precios por rol, USD, RRHH, multi-caja y auditoría. La lógica crítica de venta ya está envuelta en transacciones SQLite y el servidor local valida origen, token y licencia.

Los riesgos principales no son de “faltan módulos”, sino de **consistencia de producto y mantenibilidad**:

1. La versión 1.0.0 no refleja la historia real del repositorio.
2. El instalador no tiene identidad visual completa (icono NSIS).
3. La configuración mezcla guardados y un solo botón para secciones distintas.
4. El frontend carga demasiada información al inicio y concentra lógica en archivos monolíticos.
5. El modelo de permisos es default-allow para tablas nuevas.
6. La cobertura de pruebas es e2e; falta prueba unitaria de cálculos críticos.
7. La UX es funcional y coherente, pero densa frente a AxisPOS/Lightspeed/Square.
8. El curso de 32 capítulos cubre módulos, pero los 12 laboratorios son necesarios para operación real.

**Prioridad recomendada:** primero release engineering + Configuración + permisos; después UX y rendimiento; los laboratorios al final, con la app estabilizada.

## 2. Evidencia revisada

- 294 commits; tags históricos hasta `v1.3.9`.
- `package.json` actual: `1.0.0`; salida `release`; solo `win.icon`.
- 31 279 líneas en `src` + `electron`.
- Archivos más grandes: `dbStore.ts` 4 784 líneas, `SalesView.tsx` 3 117, `HRView.tsx` 3 054, `server/index.ts` 2 039, `SettingsView.tsx` 1 359.
- 14 archivos e2e; no hay unit tests.
- `release` contiene instalador + `win-unpacked`; `entregas` contiene copia del instalador y carpetas de curso.
- `SettingsView` tiene un `handleSave` para perfil+negocio+ticket+monedas y handlers separados solo para alertas, respaldo, turnos y listas.

## 3. Funcionalidad y cobertura

| Módulo | Estado | Observación |
|---|---|---|
| Almacén | Cubierto | Stock, tránsito, alertas, ROP/EOQ y exportaciones. |
| Inventario | Cubierto | Alta de productos, materias primas, SKU, foto, importación. |
| Movimientos | Cubierto | Entrada, salida, merma, ajuste y balance. |
| Tránsito | Cubierto | Lotes, consumo FIFO y devolución a tránsito. |
| Ventas | Cubierto | POS, descuentos, pagos, cuentas, devoluciones y anulación. |
| Cierres | Cubierto | Caja, turnos, doble turno y bloqueo. |
| Recetas | Cubierto | Ingredientes, porciones, costo y snapshot. |
| Cocina | Cubierto | Mesas, comandas y estados. |
| Consumo | Cubierto | Consumo directo/recetas/gasto variable. |
| Análisis | Cubierto | KPIs, auditoría, rotación. |
| Gráficos | Cubierto | Ventas y top productos. |
| Centro Filtrado | Cubierto | Filtros por tipo/stock/estado. |
| RRHH | Cubierto, alto riesgo | Personal, nómina, préstamos, liquidaciones, impuestos y exportes. |
| Configuración | Parcial | Muchas secciones; guardado no es por sección. |
| Registro de Acciones | Cubierto | Auditoría de acciones críticas. |
| Licencia | Cubierto | Activación, estados y modo restringido. |
| Multi-caja/LAN | Cubierto | Cajas, tablets, stock atómico y comandas. |

**Conclusión funcional:** no hay módulos ausentes; el problema es profundidad de ejecución y consistencia de la experiencia.

## 4. Hallazgos priorizados

### P1 — Alto

#### P1-1. Versión e identidad del instalador inconsistentes
- `package.json` está en 1.0.0, pero el repositorio tiene tags hasta v1.3.9 y una reescritura mayor a escritorio local.
- El instalador muestra 1.0.0 y un icono genérico/cruz roja.
- `build.nsis` no declara `installerIcon`, `uninstallerIcon` ni `installerHeaderIcon`.
- Hay instalador duplicado en `release`, `release/win-unpacked` y `entregas`.
- **Impacto:** confusión de versión, pérdida de confianza, soporte difícil.
- **Acción:** versión 2.0.0, `artifactName` con `${version}`, iconos NSIS, salida única en `entregas`, limpiar `release`.

#### P1-2. Configuración monolítica y guardado global
- `handleSave` guarda perfil, negocio, ticket y monedas juntos (`SettingsView.tsx:367`).
- Alertas, respaldo, turnos y listas ya tienen handlers separados.
- No hay estado “dirty” por sección ni aviso al salir.
- Un error de validación de moneda puede impedir guardar cambios de perfil no relacionados.
- **Impacto:** cambios parciales, pérdida de contexto, errores de usuario.
- **Acción:** Opción A + barra sticky global + aviso de salida.

#### P1-3. Carga inicial pesada y monolítica
- `fetchAll` consulta productos, movimientos, ventas (hasta 5 000), recetas, RRHH, tránsito, cierres, cuentas, PIN, roles, precios, etc. al iniciar (`dbStore.ts:972–1079`).
- `dbStore.ts` 4 784 líneas mezcla dominio, red, persistencia y UI.
- **Impacto:** arranque lento con años de datos, consumo de memoria, difícil mantenimiento.
- **Acción:** carga por módulo, paginación real, caché por consulta, dividir store por dominio.

#### P1-4. Permisos default-allow
- `TABLE_MODULES` devuelve `true` si la tabla no tiene regla (`server/index.ts:502`).
- Cualquier tabla nueva queda accesible por `/api/query` si no se registra explícitamente.
- **Impacto:** escalada de permisos silenciosa al crecer el esquema.
- **Acción:** default-deny; lista explícita de tablas públicas por rol; pruebas de autorización.

#### P1-5. RRHH concentra cálculos críticos sin unit tests
- `HRView.tsx` 3 054 líneas; nómina, IIP, CESS, préstamos, liquidaciones e impuestos.
- No hay pruebas unitarias de cálculos; solo e2e.
- **Impacto:** errores de dinero difíciles de detectar.
- **Acción:** extraer cálculo a `lib/payroll` con tests de casos límite y recibos.

### P2 — Medio

#### P2-1. `IS_ONLINE` fijo en `true`
- `dbStore.ts:14` declara `const IS_ONLINE = true`.
- Quedan ramas offline muertas o engañosas.
- **Acción:** eliminar o convertir en capacidad explícita; documentar que el backend es local.

#### P2-2. Storage sin límites de tamaño/tipo
- Upload escribe base64 y confía en `path` normalizado; no hay límite de tamaño ni extensión permitida.
- Comprobación `startsWith(documentsDir)` no verifica separador de ruta.
- **Acción:** límite, MIME/extensión, nombre generado, comprobación con `path.relative`.

#### P2-3. Accesibilidad incompleta
- Solo 51 atributos `aria/label/htmlFor` para decenas de controles.
- Tablas densas con scroll horizontal; foco y atajos inconsistentes.
- **Acción:** auditoría WCAG 2.2 AA, foco visible, etiquetas, contraste, navegación por teclado, tamaños táctiles.

#### P2-4. Diseño denso frente a benchmark
- Tema oscuro/dorado coherente, pero tablas y formularios muy densos.
- AxisPOS/Square priorizan cobro en 2–3 pasos, botones grandes y búsqueda inmediata.
- **Acción:** modo “cobro rápido”, atajos, command palette, tarjetas de resumen, menos columnas por defecto.

#### P2-5. Backup/restore sin validación de ruta visible
- `restoreDatabase(file)` recibe un nombre del cliente; revisar que solo acepte archivos dentro de la carpeta de respaldos.
- **Acción:** lista blanca de archivos, checksum y confirmación con fecha.

### P3 — Bajo

- `release` y `entregas` duplican artefactos.
- ZIP de curso y app mezclados; regla de entrega poco clara.
- Logs locales limitados a 200 entradas; no hay exportación de diagnóstico.
- Falta versión visible en la app y en reportes/tickets.
- Landing y FAQs aún muestran textos antiguos de precios/licencia (“250 USD” en FAQ).
- Muchos textos con caracteres corruptos en consola/documentación por codificación; revisar UTF-8.

## 5. Lógica y datos

**Fortalezas**
- Venta, devolución y anulación usan `transaction()` y validan tránsito.
- Devolución/anulación reponen a tránsito, no al almacén, con auditoría.
- Licencia bloquea escrituras y protege columnas sensibles.
- Origen local y token reducen CSRF/DNS rebinding.

**Riesgos**
- Cálculos de nómina/impuestos sin pruebas unitarias.
- Dependencia de `fetchAll` para consistencia entre pantallas.
- Permisos default-allow y endpoints genéricos.
- Falta reconciliación automática de stock vs movimientos.

## 6. Benchmark de diseño

| Producto | Fortaleza | Qué copiar | Qué evitar |
|---|---|---|---|
| AxisPOS | Rapidez de caja, simplicidad operativa | Atajos, cobro en pocos pasos, botones grandes | Poca profundidad analítica |
| Lightspeed | Onboarding, analítica, inventario | Asistente inicial, dashboards, filtros guardados | Complejidad de configuración |
| Square POS | Checkout veloz, hardware, UX limpia | Cobro táctil, pagos divididos, estados claros | Dependencia de ecosistema |
| Odoo POS | ERP, RRHH, contabilidad | Separación por módulos, permisos granulares | Interfaz pesada y abrumadora |

**Recomendación de diseño**
- Mantener tema oscuro/dorado, pero crear un **modo operación** de alto contraste y botones grandes.
- Reducir columnas por defecto en tablas; permitir elegir columnas.
- Añadir búsqueda global y atajos (`F2` cobrar, `F4` buscar, etc.).
- Onboarding con checklist: negocio → productos → caja → primer venta.
- Guardado por sección y feedback inmediato.
- Accesibilidad AA y navegación completa por teclado.

## 7. Configuración: opciones de guardado

1. **A — Botón por sección (recomendada):** cada tarjeta guarda y valida solo su dominio.
2. **B — Barra sticky global:** un solo guardado con contador de secciones sucias y aviso al salir.
3. **C — Auto-guardado:** debounce para campos simples; guardado explícito para moneda/licencia.
4. **D — Pestañas:** Negocio/Ventas/Cajas/Precios/Mesas/Turnos/Respaldo/Alertas/Acceso, cada una con su guardar.

**Decisión acordada:** A + barra sticky global cuando haya cambios en varias secciones + aviso al salir sin guardar.

## 8. Entrega y release engineering

- Versión **2.0.0** y política semver.
- `artifactName: "InventarioY Setup ${version}.exe"`.
- Iconos NSIS (`installerIcon`, `uninstallerIcon`, `installerHeaderIcon`).
- Salida temporal dentro de `entregas` y limpieza de `win-unpacked`.
- Un solo ejecutable final en `entregas/Entregar Cliente`.
- Sin ZIP de app ni de curso.
- Renombrar `Cliente #27_2026-12-02` a `Entregar Cliente`.
- Verificar icono con `ExtractAssociatedIcon` y prueba visual del instalador.

## 9. Laboratorios

**Recomendación: 12 laboratorios** (10 esenciales + 2 opcionales), no 15.
El curso de 32 capítulos explica; los laboratorios demuestran ejecución real.

Esenciales:
1. Producto, materia prima y receta.
2. Importación con errores.
3. Movimientos/merma/ajuste/tránsito.
4. Venta completa con escáner, descuento, pago mixto y ticket.
5. Cuenta pendiente, devolución y anulación.
6. Caja, cierre y doble turno.
7. Listas y USD.
8. Comanda/cocina/mesa.
9. RRHH: empleado, nómina, préstamo, liquidación.
10. Roles/PIN, multi-caja, respaldo/restauración y licencia vencida.

Opcionales: reportes/exportaciones y Consumo/Centro Filtrado.

## 10. Roadmap recomendado

### 30 días
- Versión 2.0.0 + iconos + salida única.
- Limpieza de `release`, ZIP y duplicados.
- Configuración por secciones + sticky + aviso.
- Corregir FAQ/landing con precios 15/150/299 USD.
- Pruebas de autorización default-deny.

### 60 días
- Refactor de `dbStore` y `SettingsView`.
- Carga paginada por módulo.
- Unit tests de nómina, impuestos, USD, unidades y licencia.
- Accesibilidad AA y modo cobro rápido.
- Validación de storage/backup.

### 90 días
- 12 laboratorios interactivos.
- Rediseño visual de tablas/dashboard.
- Command palette y atajos.
- Informe de rendimiento con datos de 3–5 años.
- Reempaquetado final y curso unificado.

## 11. Criterios de aceptación de la auditoría

- [ ] Cada módulo tiene estado, evidencia y riesgo.
- [ ] Cada hallazgo P1 tiene acción concreta y archivo/línea.
- [ ] Benchmark con 4 productos.
- [ ] Opciones de Configuración evaluadas.
- [ ] Plan de versión/icono/entregas aprobado.
- [ ] Laboratorios definidos.
- [ ] Roadmap 30/60/90 con criterios medibles.

## 12. Limitaciones

- No se ejecutó una prueba de carga con base de datos de varios años.
- No se hizo auditoría WCAG formal con lectores de pantalla.
- El benchmark es funcional/cualitativo, no una copia de interfaz.
- No se modificó nada; las correcciones requieren aprobación e implementación posterior.
