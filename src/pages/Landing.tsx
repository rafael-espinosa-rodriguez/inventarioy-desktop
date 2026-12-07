import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, BarChart3, Check, ChefHat, Clock, Database, MessageCircle,
  ShieldCheck, ShoppingCart, Users, WifiOff,
} from 'lucide-react';
import InventarioYLogo from '../components/InventarioYLogo';

type Billing = 'mensual' | 'anual' | 'vitalicio';

const PRICES: Record<Billing, { price: string; period: string; note: string }> = {
  mensual: { price: '15', period: 'USD / mes', note: 'Cancela cuando quieras.' },
  anual: { price: '150', period: 'USD / año', note: 'Ahorra $30: pagas 10 meses, usas 12.' },
  vitalicio: { price: '299', period: 'USD, pago único', note: 'Uso permanente de la versión adquirida.' },
};

const FAQ = [
  ['¿Funciona sin internet?', 'Sí. InventarioY corre en tu PC con base de datos local. Puedes vender, cobrar, imprimir y consultar sin conexión.'],
  ['¿Qué pasa si se va la luz?', 'La base de datos usa escritura atómica. Al volver la energía, el inventario, la caja y los tickets quedan como estaban.'],
  ['¿Puedo usar varias cajas o tablets?', 'Sí. La PC principal hace de servidor y las tablets o celulares de la misma red se conectan desde el navegador.'],
  ['¿Sirve para un paladar, bodega o cafetería?', 'Sí. Se adapta a ventas por unidad o peso, recetas, comandas, mesas, delivery y control de empleados.'],
  ['¿Cómo activo la licencia?', 'Instalas, configuras tu negocio y PIN, y activas con la clave que te entrega el vendedor por WhatsApp.'],
  ['¿Mis datos salen de mi equipo?', 'No. Todo queda en tu computadora. Los respaldos los controlas tú, en disco o USB.'],
];

export default function Landing() {
  const [billing, setBilling] = useState<Billing>('anual');
  const current = PRICES[billing];

  return (
    <div className="min-h-screen bg-bg text-text">
      <header className="sticky top-0 z-40 border-b border-border/60 bg-bg/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
          <Link to="/" className="flex items-center gap-3">
            <InventarioYLogo variant="image" className="h-8 w-8" />
            <span className="text-lg font-semibold tracking-tight">InventarioY</span>
          </Link>
          <nav className="hidden items-center gap-7 text-sm text-text-secondary md:flex">
            <a href="#producto" className="transition-colors hover:text-text">Producto</a>
            <a href="#precio" className="transition-colors hover:text-text">Precio</a>
            <a href="#preguntas" className="transition-colors hover:text-text">Preguntas</a>
          </nav>
          <div className="flex items-center gap-2">
            <Link to="/login" className="hidden rounded-lg px-3 py-2 text-sm font-medium text-text-secondary transition-colors hover:text-text sm:block">
              Ingresar
            </Link>
            <Link to="/register" className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-bg transition-colors hover:bg-primary-hover">
              Probar 7 días
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl gap-12 px-5 pb-20 pt-16 md:grid-cols-[1.15fr_0.85fr] md:items-center md:pt-24">
          <div>
            <p className="mb-6 inline-flex items-center gap-2 border-b border-primary/40 pb-2 text-sm font-medium text-primary">
              <WifiOff className="h-4 w-4" /> Software local para negocios cubanos
            </p>
            <h1 className="max-w-3xl text-5xl font-extrabold leading-[0.98] tracking-[-0.045em] sm:text-6xl md:text-7xl">
              Tu negocio completo,<br />sin depender de internet.
            </h1>
            <p className="mt-7 max-w-xl text-lg leading-relaxed text-text-secondary">
              Inventario, punto de venta, caja, recetas, cocina y empleados en una sola aplicación de escritorio. Rápida, privada y diseñada para trabajar cuando la conexión falla.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              <Link to="/register" className="inline-flex items-center gap-2 rounded-xl bg-primary px-6 py-3.5 text-base font-bold text-bg transition-transform hover:-translate-y-0.5 hover:bg-primary-hover">
                Empezar ahora
                <ArrowRight className="h-5 w-5" />
              </Link>
              <a href="https://wa.me/5354523884" target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-xl border border-border px-5 py-3.5 text-base font-semibold text-text transition-colors hover:border-primary/40 hover:text-primary">
                <MessageCircle className="h-5 w-5" />
                Hablar por WhatsApp
              </a>
            </div>
            <p className="mt-4 text-sm text-text-secondary">7 días gratis. Sin tarjeta. Activación manual y soporte en español.</p>
          </div>

          <div className="relative">
            <div className="absolute -inset-6 rounded-[2rem] bg-primary/5 blur-2xl" aria-hidden />
            <div className="relative overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl">
              <div className="flex items-center justify-between border-b border-border px-5 py-3">
                <span className="text-xs font-semibold uppercase tracking-[0.18em] text-text-secondary">Punto de venta</span>
                <span className="flex items-center gap-1.5 text-xs text-success"><span className="h-2 w-2 rounded-full bg-success" /> En línea local</span>
              </div>
              <div className="grid grid-cols-2 gap-3 p-5">
                {[['Arroz grano largo', '180 CUP', '12 en tránsito'], ['Pollo en piezas', '420 CUP', '8 lb'], ['Cerveza nacional', '500 CUP', '12 u'], ['Combo cubano', '650 CUP', '10 platos']].map(([n, p, s]) => (
                  <div key={n} className="rounded-xl border border-border/70 bg-bg/60 p-4">
                    <div className="mb-6 h-8 w-8 rounded-lg bg-primary/10" />
                    <p className="text-sm font-semibold">{n}</p>
                    <p className="mt-1 font-mono text-sm text-primary">{p}</p>
                    <p className="mt-0.5 text-[11px] text-text-secondary">{s}</p>
                  </div>
                ))}
              </div>
              <div className="border-t border-border px-5 py-4">
                <div className="mb-3 flex items-center justify-between text-sm"><span className="text-text-secondary">Total del carrito</span><span className="font-mono font-bold">1,750 CUP</span></div>
                <div className="rounded-lg bg-primary py-2.5 text-center text-sm font-bold text-bg">Cobrar</div>
              </div>
            </div>
          </div>
        </section>

        <section className="border-y border-border/60 bg-surface/40">
          <div className="mx-auto grid max-w-6xl grid-cols-2 gap-6 px-5 py-8 md:grid-cols-4">
            {[[WifiOff, '100 % offline'], [ShieldCheck, 'Datos en tu PC'], [Database, 'Respaldo local'], [Clock, 'Soporte real']].map(([Icon, label]) => (
              <div key={String(label)} className="flex items-center gap-3 text-sm text-text-secondary">
                <Icon className="h-5 w-5 text-primary" />
                <span>{String(label)}</span>
              </div>
            ))}
          </div>
        </section>

        <section id="producto" className="mx-auto max-w-6xl px-5 py-24">
          <div className="max-w-2xl">
            <h2 className="text-4xl font-extrabold tracking-tight md:text-5xl">No es un POS suelto.<br />Es la operación completa.</h2>
            <p className="mt-5 text-lg leading-relaxed text-text-secondary">
              La mayoría de los sistemas te obligan a elegir entre rapidez de caja y control de inventario. InventarioY une las dos cosas sin enviar tus datos a la nube.
            </p>
          </div>

          <div className="mt-14 grid gap-10 md:grid-cols-3">
            {[
              [ShoppingCart, 'Cobra rápido', 'Catálogo, escáner, descuentos, pagos mixtos y ticket. Todo en pocos pasos.'],
              [BarChart3, 'Controla el stock', 'Disponible, tránsito, mermas, recetas y alertas. Cada movimiento queda auditado.'],
              [ChefHat, 'Conecta cocina y salón', 'Mesas, comandas, estados y cobro. La cocina ve los cambios sin recargar.'],
            ].map(([Icon, title, body]) => (
              <div key={String(title)} className="border-t border-primary/30 pt-5">
                <Icon className="mb-5 h-6 w-6 text-primary" />
                <h3 className="text-xl font-bold">{String(title)}</h3>
                <p className="mt-3 leading-relaxed text-text-secondary">{String(body)}</p>
              </div>
            ))}
          </div>

          <div className="mt-20 grid gap-12 border-t border-border pt-14 md:grid-cols-2 md:items-start">
            <div>
              <h2 className="text-3xl font-extrabold tracking-tight md:text-4xl">Del primer producto al cierre del día.</h2>
              <p className="mt-4 text-text-secondary">Un flujo pensado para dueños y empleados, no para técnicos.</p>
            </div>
            <ol className="space-y-6">
              {[
                ['Configura tu negocio', 'Nombre, PIN y monedas. En minutos.'],
                ['Carga tu inventario', 'A mano o desde Excel, con vista previa y validaciones.'],
                ['Vende y cierra', 'Cobra, imprime, cuadra caja y revisa reportes.'],
              ].map(([t, d], i) => (
                <li key={t} className="flex gap-4">
                  <span className="font-mono text-sm font-bold text-primary">0{i + 1}</span>
                  <div><p className="font-semibold">{t}</p><p className="mt-1 text-sm text-text-secondary">{d}</p></div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="precio" className="border-y border-border/60 bg-surface/40 py-24">
          <div className="mx-auto max-w-4xl px-5">
            <div className="flex flex-col gap-8 md:flex-row md:items-end md:justify-between">
              <div>
                <h2 className="text-4xl font-extrabold tracking-tight md:text-5xl">Un precio claro.</h2>
                <p className="mt-3 text-text-secondary">Sin límites de productos, ventas ni usuarios.</p>
              </div>
              <div className="inline-flex rounded-xl border border-border bg-bg p-1">
                {(['mensual', 'anual', 'vitalicio'] as Billing[]).map((b) => (
                  <button key={b} type="button" onClick={() => setBilling(b)} className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${billing === b ? 'bg-primary text-bg' : 'text-text-secondary hover:text-text'}`}>
                    {b === 'mensual' ? 'Mensual' : b === 'anual' ? 'Anual' : 'Vitalicio'}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-10 grid gap-8 rounded-2xl border border-border bg-bg p-8 md:grid-cols-[1fr_0.8fr] md:p-10">
              <div>
                <p className="text-sm font-semibold uppercase tracking-[0.16em] text-primary">Licencia profesional</p>
                <div className="mt-4 flex items-baseline gap-2">
                  <span className="text-6xl font-extrabold tracking-tight">${current.price}</span>
                  <span className="text-sm text-text-secondary">{current.period}</span>
                </div>
                <p className="mt-3 text-sm text-text-secondary">{current.note}</p>
                <a href="https://wa.me/5354523884" target="_blank" rel="noreferrer" className="mt-8 inline-flex items-center gap-2 rounded-xl bg-primary px-6 py-3 font-bold text-bg hover:bg-primary-hover">
                  <MessageCircle className="h-5 w-5" /> Solicitar licencia
                </a>
              </div>
              <ul className="space-y-3 text-sm">
                {['Inventario y POS completos', 'Caja, cierres y reportes', 'Recetas, cocina y mesas', 'Empleados, PIN y roles', 'Multi-caja en red local', 'Respaldos y modo offline'].map((f) => (
                  <li key={f} className="flex items-center gap-2.5"><Check className="h-4 w-4 text-success" />{f}</li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section id="preguntas" className="mx-auto max-w-4xl px-5 py-24">
          <h2 className="text-4xl font-extrabold tracking-tight">Preguntas reales.</h2>
          <div className="mt-10 divide-y divide-border border-y border-border">
            {FAQ.map(([q, a]) => (
              <details key={q} className="group py-5">
                <summary className="cursor-pointer list-none pr-8 text-lg font-semibold marker:hidden">{q}</summary>
                <p className="mt-3 max-w-2xl leading-relaxed text-text-secondary">{a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="border-t border-border bg-surface/40 py-20">
          <div className="mx-auto flex max-w-4xl flex-col items-start justify-between gap-8 px-5 md:flex-row md:items-center">
            <div>
              <h2 className="text-3xl font-extrabold tracking-tight md:text-4xl">Empieza con 7 días gratis.</h2>
              <p className="mt-3 text-text-secondary">Sin tarjeta. Sin internet. Sin letra pequeña.</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link to="/register" className="rounded-xl bg-primary px-6 py-3.5 font-bold text-bg hover:bg-primary-hover">Crear mi negocio</Link>
              <a href="https://wa.me/5354523884" target="_blank" rel="noreferrer" className="rounded-xl border border-border px-6 py-3.5 font-semibold hover:border-primary/40">WhatsApp</a>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border px-5 py-10">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 text-sm text-text-secondary sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3"><InventarioYLogo variant="image" className="h-6 w-6" /><span>InventarioY · Software local para negocios</span></div>
          <div className="flex gap-5"><Link to="/login" className="hover:text-text">Ingresar</Link><Link to="/register" className="hover:text-text">Crear negocio</Link></div>
        </div>
      </footer>
    </div>
  );
}
