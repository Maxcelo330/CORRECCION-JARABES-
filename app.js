/* =====================================================================
   CORRECCIÓN DE JARABES · PWA
   Metodología de la planilla J2:
   1) Producto y unidades  →  especificaciones
   2) °Brix del jarabe simple (meta 60)  →  agua a agregar (col. Q)
   3) °Brix real y volumen real  →  verificación contra VOLUMEN MÁX Y MÍN
   ===================================================================== */
'use strict';

/* ══════════════════ 1 · MOTOR DE CÁLCULO ══════════════════ */

/** Densidad del jarabe según °Brix (polinomio del libro, cols. K/W/Y de J2) */
function densidad(brix) {
  const b = Number(brix);
  if (!isFinite(b)) return NaN;
  return 0.99732
       + 3.84785e-3  * b
       + 1.29732e-5  * b * b
       + 6.29838e-8  * b * b * b
       - 2.36716e-10 * b * b * b * b;
}

/**
 * AGUA A AGREGAR — fórmula de la columna Q de la planilla J2:
 *   Q = L·(100−V)/V·0,9982 − L·(100−P)/P·0,9982
 *   L = azúcar teórico del lote [Kg] · V = °Brix estándar del producto
 *   P = °Brix medido del jarabe simple
 */
function aguaAAgregar(azucar, brixStd, brixJS) {
  if (!isFinite(azucar) || !isFinite(brixJS) || brixJS <= 0 || brixStd <= 0) return NaN;
  return (azucar * (100 - brixStd) / brixStd * RHO_AGUA)
       - (azucar * (100 - brixJS) / brixJS * RHO_AGUA);
}

/** Volumen de jarabe simple al °Brix medido (col. O):  O = L·100/(P·ρ(P)) */
function volumenJS(azucar, brixJS) {
  if (!isFinite(azucar) || !isFinite(brixJS) || brixJS <= 0) return NaN;
  return azucar * 100 / (brixJS * densidad(brixJS));
}

/** Rango de volumen (hoja VOLUMEN MÁX Y MÍN):  teórico ±0,5 % */
function rangoVolumen(p, un) {
  const teo = p.volUnidad * un;
  return { teo, min: teo * (1 - TOL.volumen / 100), max: teo * (1 + TOL.volumen / 100) };
}

/** Evaluación de la verificación final */
function verificar(p, un, volReal, brixReal) {
  const rg = rangoVolumen(p, un);
  const out = { rg, nivel: null, msg: '', det: [] };
  const hayVol = isFinite(volReal) && volReal > 0;
  const hayBrix = isFinite(brixReal) && brixReal > 0;
  if (!hayVol && !hayBrix) return out;

  let volOk = true, brixOk = true;

  if (hayVol) {
    out.difVol = (volReal - rg.teo) / rg.teo * 100;
    if (volReal < rg.min) { volOk = false; out.det.push(`Volumen ${fmt(rg.min - volReal, 0)} L por debajo del mínimo`); }
    else if (volReal > rg.max) { volOk = false; out.det.push(`Volumen ${fmt(volReal - rg.max, 0)} L por encima del máximo`); }
    else out.det.push(`Volumen dentro de rango (${out.difVol >= 0 ? '+' : ''}${fmt(out.difVol, 2)} %)`);
  }
  if (hayBrix) {
    out.difBrix = brixReal - p.brix;
    if (Math.abs(out.difBrix) > TOL.brix) { brixOk = false; out.det.push(`°Brix fuera de rango (${out.difBrix > 0 ? '+' : ''}${fmt(out.difBrix, 2)} °Bx)`); }
    else out.det.push(`°Brix dentro de rango (${out.difBrix >= 0 ? '+' : ''}${fmt(out.difBrix, 2)} °Bx)`);
  }

  if (volOk && brixOk) { out.nivel = 'ok'; out.msg = 'LOTE CONFORME'; }
  else if (!volOk && hayBrix && brixOk) { out.nivel = 'bad'; out.msg = 'VOLUMEN FUERA DE RANGO'; }
  else if (volOk && !brixOk) { out.nivel = 'bad'; out.msg = '°BRIX FUERA DE RANGO'; }
  else { out.nivel = 'bad'; out.msg = 'FUERA DE ESPECIFICACIÓN'; }
  return out;
}

/* ══════════════════ 2 · UTILIDADES ══════════════════ */

const $  = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : NaN; };

function fmt(v, dec = 2) {
  if (!isFinite(v)) return '—';
  return Number(v).toLocaleString('es-BO', { minimumFractionDigits: dec, maximumFractionDigits: dec });
}
function fecha(d) { const x = new Date(d); return isNaN(x) ? '—' : x.toLocaleDateString('es-BO', { day: '2-digit', month: '2-digit', year: 'numeric' }); }
function hoyISO() { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); }

let toastT;
function toast(msg, tipo = '') {
  const t = $('#toast');
  t.textContent = msg; t.className = 'toast show ' + tipo;
  clearTimeout(toastT); toastT = setTimeout(() => t.className = 'toast ' + tipo, 2600);
}

const prod = a => PRODUCTOS.find(p => p.abrev === a);

/* ══════════════════ 3 · ALMACENAMIENTO ══════════════════ */

/**
 * Capa de almacenamiento con dos motores:
 *   1) IndexedDB  — preferido
 *   2) localStorage — respaldo automático si IndexedDB no está disponible
 *      (modo incógnito, archivo abierto con file://, permisos bloqueados,
 *       o una pestaña vieja que bloquea la actualización de la base)
 * Nunca falla en silencio: si algo sale mal se avisa en pantalla.
 */
const DB = (() => {
  const NAME = 'jarabes-db';
  const LS_REG = 'jarabes:planillas', LS_CFG = 'jarabes:config';
  let db = null, modo = null, abriendo = null;

  /* ---------- respaldo en localStorage ---------- */
  const ls = {
    leer(k, def) { try { return JSON.parse(localStorage.getItem(k)) ?? def; } catch { return def; } },
    escribir(k, v) { localStorage.setItem(k, JSON.stringify(v)); },
    all()  { return this.leer(LS_REG, []); },
    put(r) {
      const l = this.all();
      if (r.id == null) r.id = (l.reduce((m, x) => Math.max(m, x.id || 0), 0) || 0) + 1;
      const i = l.findIndex(x => x.id === r.id);
      i >= 0 ? l[i] = r : l.push(r);
      this.escribir(LS_REG, l); return r.id;
    },
    del(id) { this.escribir(LS_REG, this.all().filter(x => x.id !== id)); },
    clear() { this.escribir(LS_REG, []); },
    get(k)  { const c = this.leer(LS_CFG, {}); return k in c ? { k, v: c[k] } : undefined; },
    set(k, v) { const c = this.leer(LS_CFG, {}); c[k] = v; this.escribir(LS_CFG, c); }
  };

  const crearStores = d => {
    if (!d.objectStoreNames.contains('planillas'))
      d.createObjectStore('planillas', { keyPath: 'id', autoIncrement: true });
    if (!d.objectStoreNames.contains('config'))
      d.createObjectStore('config', { keyPath: 'k' });
  };

  /** Abre pidiendo una versión concreta */
  function abrirVersion(ver) {
    return new Promise((res, rej) => {
      let rq;
      try { rq = ver ? indexedDB.open(NAME, ver) : indexedDB.open(NAME); }
      catch (e) { return rej(e); }
      // Si otra pestaña tiene la base abierta en una versión anterior
      rq.onblocked = () => rej(new Error('bloqueada'));
      rq.onupgradeneeded = e => crearStores(e.target.result);
      rq.onsuccess = e => res(e.target.result);
      rq.onerror = () => rej(rq.error || new Error('error al abrir'));
      // Si no responde en 4 s, no dejamos la promesa colgada
      setTimeout(() => rej(new Error('sin respuesta')), 4000);
    });
  }

  /** Abre la base y garantiza que existan los almacenes que necesitamos */
  async function abrir() {
    if (db) return db;
    if (!('indexedDB' in self) || !self.indexedDB) throw new Error('sin indexedDB');

    let d = await abrirVersion(null);                 // versión actual, sea cual sea
    if (!d.objectStoreNames.contains('planillas') || !d.objectStoreNames.contains('config')) {
      const siguiente = d.version + 1;                // faltan almacenes → subimos versión
      d.close();
      d = await abrirVersion(siguiente);
    }
    d.onversionchange = () => { d.close(); db = null; };
    db = d;
    return db;
  }

  /** Decide el motor una sola vez */
  function listo() {
    if (abriendo) return abriendo;
    abriendo = abrir()
      .then(() => { modo = 'idb'; })
      .catch(e => {
        modo = 'ls';
        console.warn('IndexedDB no disponible, se usa localStorage:', e && e.message);
      });
    return abriendo;
  }

  const w = rq => new Promise((res, rej) => {
    rq.onsuccess = e => res(e.target.result);
    rq.onerror = () => rej(rq.error);
  });
  const store = (s, m) => db.transaction(s, m).objectStore(s);

  /** Ejecuta contra IndexedDB; si algo falla, cae a localStorage */
  async function op(idbFn, lsFn) {
    await listo();
    if (modo === 'idb') {
      try { return await idbFn(); }
      catch (e) {
        console.warn('Fallo en IndexedDB, se pasa a localStorage:', e && e.message);
        modo = 'ls';
      }
    }
    return lsFn();
  }

  return {
    get motor() { return modo; },
    all()     { return op(() => w(store('planillas', 'readonly').getAll()), () => ls.all()); },
    put(r)    { return op(() => w(store('planillas', 'readwrite').put(r)),  () => ls.put(r)); },
    del(id)   { return op(() => w(store('planillas', 'readwrite').delete(id)), () => ls.del(id)); },
    clear()   { return op(() => w(store('planillas', 'readwrite').clear()), () => ls.clear()); },
    get(k)    { return op(() => w(store('config', 'readonly').get(k)),      () => ls.get(k)); },
    set(k, v) { return op(() => w(store('config', 'readwrite').put({ k, v })), () => ls.set(k, v)); }
  };
})();

let REGISTROS = [];

/* ══════════════════ 4 · NAVEGACIÓN ══════════════════ */

$$('.tab').forEach(t => t.addEventListener('click', () => {
  $$('.tab').forEach(x => x.classList.remove('active'));
  $$('.view').forEach(x => x.classList.remove('active'));
  t.classList.add('active');
  $('#view-' + t.dataset.view).classList.add('active');
  window.scrollTo(0, 0);
  if (t.dataset.view === 'registros') { renderRegistros(); contarExport(); }
}));

/* ══════════════════ 5 · ARRANQUE DE SELECTS ══════════════════ */

const UNIDADES_RAPIDAS = [16, 24, 32, 48, 64, 80, 96, 128];

function llenarSelects() {
  const opts = PRODUCTOS.map(p => `<option value="${p.abrev}">${p.producto}</option>`).join('');
  ['#f_prod', '#p_prod'].forEach(s => {
    const el = $(s), v = el.value;
    el.innerHTML = '<option value="">Seleccionar producto…</option>' + opts;
    if (v) el.value = v;
  });
  $('#dl_op').innerHTML = OPERADORES.map(o => `<option value="${o}">`).join('');
  $('#f_quick').innerHTML = UNIDADES_RAPIDAS.map(n => `<button type="button" data-u="${n}">${n}</button>`).join('');
}
$('#f_quick').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  $('#f_un').value = b.dataset.u;
  $$('#f_quick button').forEach(x => x.classList.toggle('sel', x === b));
  calc();
});

/* ══════════════════ 6 · FLUJO PRINCIPAL ══════════════════ */

let ULTIMO = null;

function calc() {
  const p  = prod($('#f_prod').value);
  const un = num($('#f_un').value);
  const hayLote = p && isFinite(un) && un > 0;

  /* ── Paso 1: especificaciones ── */
  $('#f_specs').innerHTML = p ? `
    <div class="spec hi"><span>°Brix estándar</span><b>${fmt(p.brix, 2)}</b><i>°Bx</i></div>
    <div class="spec"><span>Volumen/unidad</span><b>${fmt(p.volUnidad, 2)}</b><i>L</i></div>
    <div class="spec"><span>Azúcar/unidad</span><b>${fmt(p.azReal, 2)}</b><i>Kg</i></div>
    <div class="spec"><span>Vencimiento</span><b>${p.dias}</b><i>días</i></div>` : '';

  $('#paso2').hidden = !hayLote;
  $('#paso3').hidden = !hayLote;
  if (!hayLote) { ULTIMO = null; return; }

  const azucar = un * p.azTeorico;              // L de la fórmula (azúcar teórico)
  const rg = rangoVolumen(p, un);

  /* ── Paso 2: agua según °Brix del jarabe simple ── */
  const brixJS = num($('#f_brixJS').value);
  const jsEstado = $('#js_estado');
  const aguaCard = $('#aguaCard');
  const datos = $('#datosJS');

  if (isFinite(brixJS) && brixJS > 0) {
    const agua = aguaAAgregar(azucar, p.brix, brixJS);
    const vjs  = volumenJS(azucar, brixJS);
    const d60  = brixJS - BRIX_JS_DEFAULT;

    jsEstado.className = 'under ' + (Math.abs(d60) < 0.005 ? 'ok' : (brixJS < BRIX_JS_DEFAULT ? 'warn' : ''));
    jsEstado.innerHTML = Math.abs(d60) < 0.005
      ? 'En la meta de 60,00 °Bx.'
      : `${Math.abs(d60).toLocaleString('es-BO', {maximumFractionDigits: 2})} °Bx ${d60 < 0 ? 'por debajo' : 'por encima'} de la meta de 60,00.`;

    aguaCard.hidden = false;
    datos.hidden = false;

    if (agua > 0.5) {
      aguaCard.className = 'agua-card';
      $('#r_agua').innerHTML = fmt(agua, 0) + ' <small style="font-size:17px">L</small>';
      $('#r_agua_sub').textContent = `Para llevar el jarabe de ${fmt(brixJS, 2)} °Bx al estándar de ${fmt(p.brix, 2)} °Bx`;
    } else if (agua >= -0.5) {
      aguaCard.className = 'agua-card cero';
      $('#r_agua').textContent = '0 L';
      $('#r_agua_sub').textContent = 'El jarabe simple ya está al °Brix del producto';
    } else {
      aguaCard.className = 'agua-card neg';
      $('#r_agua').textContent = 'Sin agua';
      $('#r_agua_sub').textContent = `El °Brix medido (${fmt(brixJS, 2)}) está por debajo del estándar del producto (${fmt(p.brix, 2)}). No agregar agua.`;
    }

    $('#r_az').textContent  = fmt(azucar, 0);
    $('#r_vjs').textContent = fmt(vjs, 0);
    $('#r_bstd').textContent = fmt(p.brix, 2);

    ULTIMO = { p, un, azucar, brixJS, agua: Math.max(0, agua), vjs, rg };
  } else {
    jsEstado.textContent = '';
    jsEstado.className = 'under';
    aguaCard.hidden = true;
    datos.hidden = true;
    ULTIMO = { p, un, azucar, brixJS: NaN, agua: NaN, vjs: NaN, rg };
  }

  /* ── Paso 3: verificación ── */
  $('#v_min').textContent = fmt(rg.min, 0);
  $('#v_teo').textContent = fmt(rg.teo, 0);
  $('#v_max').textContent = fmt(rg.max, 0);

  const volReal  = num($('#f_volReal').value);
  const brixReal = num($('#f_brixReal').value);
  const gauge = $('#gauge');

  if (isFinite(volReal) && volReal > 0) {
    // Escala del medidor: teórico ±1 %  (la banda verde ocupa del 25 % al 75 % = ±0,5 %)
    const span = rg.teo * 0.01;
    const pos = Math.max(2, Math.min(98, ((volReal - (rg.teo - span)) / (span * 2)) * 100));
    gauge.hidden = false;
    $('#g_mark').style.left = pos + '%';
    $('#g_min').textContent = fmt(rg.min, 0);
    $('#g_teo').textContent = fmt(rg.teo, 0) + ' L';
    $('#g_max').textContent = fmt(rg.max, 0);
  } else gauge.hidden = true;

  const ver = verificar(p, un, volReal, brixReal);
  const vv = $('#veredicto');
  if (ver.nivel) {
    vv.hidden = false;
    vv.className = 'veredicto ' + ver.nivel;
    $('#v_msg').textContent = ver.msg;
    $('#v_det').textContent = ver.det.join(' · ');
  } else vv.hidden = true;

  if (ULTIMO) Object.assign(ULTIMO, { volReal, brixReal, ver });
}

['#f_prod', '#f_un', '#f_tanque', '#f_brixJS', '#f_volReal', '#f_brixReal'].forEach(s => {
  $(s).addEventListener('input', calc);
  $(s).addEventListener('change', calc);
});
$('#f_operador').addEventListener('change', () => DB.set('operador', $('#f_operador').value).catch(() => {}));

$('#btnLimpiar').addEventListener('click', () => {
  ['#f_un', '#f_tanque', '#f_brixJS', '#f_volReal', '#f_brixReal'].forEach(s => $(s).value = '');
  $$('#f_quick button').forEach(x => x.classList.remove('sel'));
  calc();
  window.scrollTo({ top: 0, behavior: 'smooth' });
});

/* ── Guardar ── */
$('#btnGuardar').addEventListener('click', async () => {
  if (!ULTIMO) return toast('Elige el producto y las unidades', 'bad');
  const btn = $('#btnGuardar');
  const u = ULTIMO;
  btn.disabled = true;
  const txt = btn.textContent;
  btn.textContent = 'Guardando…';
  try {
    await DB.put({
      ts: Date.now(), fecha: hoyISO(),
      abrev: u.p.abrev, producto: u.p.producto,
      tanque: $('#f_tanque').value, operador: $('#f_operador').value,
      unidades: u.un, azucar: u.azucar,
      brixJS: isFinite(u.brixJS) ? u.brixJS : null,
      agua: isFinite(u.agua) ? u.agua : null,
      volMin: u.rg.min, volTeo: u.rg.teo, volMax: u.rg.max,
      volReal: isFinite(u.volReal) ? u.volReal : null,
      brixReal: isFinite(u.brixReal) ? u.brixReal : null,
      estado: u.ver && u.ver.nivel ? u.ver.nivel : null,
      estadoMsg: u.ver && u.ver.msg ? u.ver.msg : null
    });
    REGISTROS = await DB.all();
    renderRegistros();
    contarExport();
    toast(`Registro guardado · ${REGISTROS.length} en total`, 'ok');
  } catch (e) {
    console.error(e);
    toast('No se pudo guardar: ' + (e && e.message ? e.message : 'error desconocido'), 'bad');
  } finally {
    btn.disabled = false;
    btn.textContent = txt;
  }
});

/* ── Imagen ── */
$('#btnImg').addEventListener('click', async () => {
  if (!ULTIMO) return toast('Completa el producto y las unidades', 'bad');
  const u = ULTIMO;
  const agua = isFinite(u.agua) && u.agua > 0.5;
  const ver = u.ver && u.ver.nivel;
  const colores = { ok: ['#EAF8F0', '#0E8F4E'], warn: ['#FFF6E5', '#B26A00'], bad: ['#FFEDED', '#C2000B'] };

  const d = document.createElement('div');
  d.className = 'shot';
  d.innerHTML = `
    <div class="shot-hd">
      <h2>${u.p.producto}</h2>
      <p>${fmt(u.un, 0)} unidades · Tanque ${$('#f_tanque').value || '—'} · ${new Date().toLocaleString('es-BO')}</p>
    </div>
    <div class="shot-bd">
      <div class="shot-row"><span>°Brix estándar del producto</span><b>${fmt(u.p.brix, 2)} °Bx</b></div>
      <div class="shot-row"><span>Azúcar del lote</span><b>${fmt(u.azucar, 0)} Kg</b></div>
      ${isFinite(u.brixJS) ? `<div class="shot-row"><span>°Brix jarabe simple medido</span><b>${fmt(u.brixJS, 2)} °Bx</b></div>` : ''}
      ${agua ? `<div class="shot-big" style="background:linear-gradient(135deg,#0A6FCB,#1391E8)"><em>Agua a agregar</em><b>${fmt(u.agua, 0)} L</b></div>` : ''}
      <div class="shot-3col">
        <div><span>Volumen mínimo</span><b>${fmt(u.rg.min, 0)}</b></div>
        <div class="hi"><span>Volumen teórico</span><b>${fmt(u.rg.teo, 0)}</b></div>
        <div><span>Volumen máximo</span><b>${fmt(u.rg.max, 0)}</b></div>
      </div>
      ${isFinite(u.volReal) && u.volReal > 0 ? `<div class="shot-row"><span>Volumen real medido</span><b>${fmt(u.volReal, 0)} L</b></div>` : ''}
      ${isFinite(u.brixReal) && u.brixReal > 0 ? `<div class="shot-row"><span>°Brix real medido</span><b>${fmt(u.brixReal, 2)} °Bx</b></div>` : ''}
      ${ver ? `<div class="shot-badge" style="background:${colores[u.ver.nivel][0]};color:${colores[u.ver.nivel][1]}">${u.ver.msg}</div>` : ''}
      <div class="shot-foot">Tolerancias: volumen ±${TOL.volumen} % · °Brix ±${TOL.brix}${$('#f_operador').value ? ' · Operador: ' + $('#f_operador').value : ''}</div>
    </div>`;
  document.body.appendChild(d);
  await capturar(d, `Planilla_${u.p.abrev}_${hoyISO()}.png`);
  d.remove();
});

/* ══════════════════ 7 · VISTA PRODUCTOS ══════════════════ */

function renderFicha() {
  const p = prod($('#p_prod').value);
  $('#p_ficha').innerHTML = p ? `<div class="ficha">
    <div class="fr key"><span>°Brix estándar</span><b>${fmt(p.brix, 2)}<em>°Bx</em></b></div>
    <div class="fr key"><span>Volumen por unidad</span><b>${fmt(p.volUnidad, 2)}<em>L</em></b></div>
    <div class="fr"><span>Rango de °Brix aceptado</span><b>${fmt(p.brix - TOL.brix, 2)} – ${fmt(p.brix + TOL.brix, 2)}<em>°Bx</em></b></div>
    <div class="fr"><span>Azúcar teórico</span><b>${fmt(p.azTeorico, 3)}<em>Kg/un</em></b></div>
    <div class="fr"><span>Azúcar real (SAP)</span><b>${fmt(p.azReal, 3)}<em>Kg/un</em></b></div>
    <div class="fr"><span>Días de vencimiento</span><b>${p.dias}<em>días</em></b></div>
    <div class="fr"><span>Densidad al estándar</span><b>${fmt(densidad(p.brix), 5)}<em>g/mL</em></b></div>
    <div class="fr"><span>Fórmula (MMI)</span><b style="font-size:13px">${p.mmi}</b></div>
  </div>` : '';
}
$('#p_prod').addEventListener('change', renderFicha);

function renderTabla() {
  const q = $('#p_buscar').value.trim().toLowerCase();
  const l = PRODUCTOS.filter(p => !q || (p.abrev + ' ' + p.producto).toLowerCase().includes(q));
  $('#p_tabla').innerHTML = `
    <thead><tr><th>Producto</th><th>Abrev.</th><th>°Brix</th><th>L / un</th><th>Az. Kg/un</th><th>Días</th></tr></thead>
    <tbody>${l.map(p => `<tr>
      <td>${p.producto}</td><td><span class="ab">${p.abrev}</span></td>
      <td>${fmt(p.brix, 2)}</td><td>${fmt(p.volUnidad, 2)}</td>
      <td>${fmt(p.azReal, 2)}</td><td>${p.dias}</td></tr>`).join('')}</tbody>`;
}
$('#p_buscar').addEventListener('input', renderTabla);

/* ══════════════════ 8 · REGISTROS ══════════════════ */

function listaFiltrada() {
  const q = $('#r_buscar').value.trim().toLowerCase();
  let l = [...REGISTROS].sort((a, b) => b.ts - a.ts);
  if (q) l = l.filter(r => [r.abrev, r.producto, r.tanque, r.operador, r.fecha].join(' ').toLowerCase().includes(q));
  return l;
}

function renderRegistros() {
  const l = listaFiltrada();
  $('#r_count').textContent = REGISTROS.length;
  const c = $('#r_lista');
  if (!l.length) { c.innerHTML = '<div class="empty">Sin registros todavía.<br>Guarda una planilla para verla aquí.</div>'; return; }

  c.innerHTML = l.map(r => {
    const pill = r.estado
      ? `<span class="pill ${r.estado}">${r.estado === 'ok' ? 'CONFORME' : 'FUERA DE RANGO'}</span>`
      : '<span class="pill warn">SIN VERIFICAR</span>';
    return `<div class="item">
      <div class="item-top">
        <div><div class="item-t">${r.producto}</div>
        <div class="item-s">${fecha(r.fecha)} · ${fmt(r.unidades, 0)} un · Tanque ${r.tanque || '—'}${r.operador ? ' · ' + r.operador : ''}</div></div>
        ${pill}
      </div>
      <div class="item-tags">
        ${r.agua != null && r.agua > 0.5 ? `<span class="tag agua">+${fmt(r.agua, 0)} L agua</span>` : ''}
        ${r.brixJS != null ? `<span class="tag">JS ${fmt(r.brixJS, 2)} °Bx</span>` : ''}
        <span class="tag">Teórico ${fmt(r.volTeo, 0)} L</span>
        ${r.volReal != null ? `<span class="tag">Real ${fmt(r.volReal, 0)} L</span>` : ''}
        ${r.brixReal != null ? `<span class="tag">${fmt(r.brixReal, 2)} °Bx</span>` : ''}
      </div>
      <div class="item-acts">
        <button onclick="cargar(${r.id})">Cargar</button>
        <button class="del" onclick="borrar(${r.id})">Borrar</button>
      </div>
    </div>`;
  }).join('');
}
$('#r_buscar').addEventListener('input', renderRegistros);

async function borrar(id) {
  if (!confirm('¿Borrar este registro?')) return;
  try {
    await DB.del(id);
    REGISTROS = await DB.all();
    renderRegistros(); contarExport(); toast('Registro borrado');
  } catch (e) { console.error(e); toast('No se pudo borrar', 'bad'); }
}
function cargar(id) {
  const r = REGISTROS.find(x => x.id === id); if (!r) return;
  $('#f_prod').value = r.abrev;
  $('#f_un').value = r.unidades;
  $('#f_tanque').value = r.tanque || '';
  $('#f_brixJS').value = r.brixJS ?? '';
  $('#f_volReal').value = r.volReal ?? '';
  $('#f_brixReal').value = r.brixReal ?? '';
  $('#f_operador').value = r.operador || '';
  document.querySelector('.tab[data-view="planilla"]').click();
  calc();
}

/* ══════════════════ 9 · EXPORTACIÓN ══════════════════ */

const COLS = ['N°','FECHA','PRODUCTO','ABREV.','N° TANQUE','UNIDADES','AZÚCAR [Kg]',
  '°BRIX JARABE SIMPLE','AGUA AGREGADA [L]','VOLUMEN MÍNIMO [L]','VOLUMEN TEÓRICO [L]',
  'VOLUMEN MÁXIMO [L]','VOLUMEN REAL [L]','°BRIX REAL','°BRIX ESTÁNDAR','ESTADO','OPERADOR'];

const r2 = (v, d = 2) => (v == null || !isFinite(v)) ? '' : Number(Number(v).toFixed(d));

function fila(r, i) {
  const p = prod(r.abrev);
  return [i + 1, r.fecha, r.producto, r.abrev, r.tanque || '', r2(r.unidades, 0), r2(r.azucar, 1),
    r2(r.brixJS), r2(r.agua, 1), r2(r.volMin, 0), r2(r.volTeo, 0), r2(r.volMax, 0),
    r2(r.volReal, 0), r2(r.brixReal), p ? p.brix : '',
    r.estadoMsg || '', r.operador || ''];
}

function enRango() {
  const d = $('#x_desde').value, h = $('#x_hasta').value;
  return [...REGISTROS].filter(r => (!d || r.fecha >= d) && (!h || r.fecha <= h)).sort((a, b) => a.ts - b.ts);
}
function contarExport() {
  const n = enRango().length;
  $('#x_conteo').textContent = `${n} registro${n === 1 ? '' : 's'} en el rango (vacío = todos).`;
}
['#x_desde', '#x_hasta'].forEach(s => $(s).addEventListener('change', contarExport));

$('#x_xlsx').addEventListener('click', () => {
  const l = enRango(); if (!l.length) return toast('No hay registros', 'bad');
  const ws = XLSX.utils.aoa_to_sheet([
    ['CORRECCIÓN DE JARABES — PLANILLA'], ['Generado: ' + new Date().toLocaleString('es-BO')], [],
    COLS, ...l.map(fila)]);
  ws['!cols'] = COLS.map(c => ({ wch: Math.max(11, Math.min(c.length + 3, 26)) }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Planillas');
  const e = XLSX.utils.aoa_to_sheet([
    ['PRODUCTO','ABREV.','FÓRMULA (MMI)','°BRIX ESTÁNDAR','VOLUMEN L/UNIDAD','DÍAS VENC.','AZÚCAR REAL Kg/un','AZÚCAR TEÓRICO Kg/un'],
    ...PRODUCTOS.map(p => [p.producto, p.abrev, p.mmi, p.brix, p.volUnidad, p.dias, p.azReal, p.azTeorico])]);
  e['!cols'] = [{wch:34},{wch:11},{wch:24},{wch:16},{wch:17},{wch:11},{wch:18},{wch:20}];
  XLSX.utils.book_append_sheet(wb, e, 'Especificaciones');
  XLSX.writeFile(wb, `Planillas_Jarabes_${hoyISO()}.xlsx`);
  toast('Excel generado', 'ok');
});

$('#x_pdf').addEventListener('click', () => {
  const l = enRango(); if (!l.length) return toast('No hay registros', 'bad');
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  doc.setFillColor(244, 0, 9); doc.rect(0, 0, 297, 18, 'F');
  doc.setTextColor(255).setFontSize(14).setFont(undefined, 'bold');
  doc.text('CORRECCIÓN DE JARABES', 10, 12);
  doc.setFontSize(8).setFont(undefined, 'normal');
  doc.text(new Date().toLocaleString('es-BO'), 287, 12, { align: 'right' });

  doc.autoTable({
    head: [['N°','Fecha','Producto','Tanque','Un.','Azúcar\n[Kg]','°Bx\nJS','Agua\n[L]',
            'Vol. mín\n[L]','Vol. teór.\n[L]','Vol. máx\n[L]','Vol. real\n[L]','°Bx\nreal','Estado','Operador']],
    body: l.map((r, i) => [i + 1, fecha(r.fecha), r.producto, r.tanque || '', fmt(r.unidades, 0),
      fmt(r.azucar, 0), r.brixJS != null ? fmt(r.brixJS, 2) : '—',
      r.agua != null && r.agua > 0.5 ? fmt(r.agua, 0) : '—',
      fmt(r.volMin, 0), fmt(r.volTeo, 0), fmt(r.volMax, 0),
      r.volReal != null ? fmt(r.volReal, 0) : '—',
      r.brixReal != null ? fmt(r.brixReal, 2) : '—',
      r.estado === 'ok' ? 'CONFORME' : (r.estado ? 'FUERA' : '—'), r.operador || '']),
    startY: 23,
    styles: { fontSize: 7.4, cellPadding: 1.8, halign: 'center', lineColor: [222,226,230], lineWidth: .1, font: 'helvetica' },
    headStyles: { fillColor: [244,0,9], textColor: 255, fontSize: 6.8, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248,249,250] },
    columnStyles: { 2: { halign: 'left', cellWidth: 40 } },
    margin: { left: 7, right: 7 },
    didParseCell: d => {
      if (d.section !== 'body') return;
      if (d.column.index === 13) {
        if (d.cell.raw === 'CONFORME') { d.cell.styles.textColor = [14,143,78]; d.cell.styles.fontStyle = 'bold'; }
        if (d.cell.raw === 'FUERA')    { d.cell.styles.textColor = [194,0,11]; d.cell.styles.fontStyle = 'bold'; }
      }
      if (d.column.index === 7 && d.cell.raw !== '—') d.cell.styles.textColor = [10,111,203];
    },
    didDrawPage: () => {
      doc.setFontSize(7).setTextColor(130);
      doc.text(`Página ${doc.internal.getNumberOfPages()} · Tolerancias: volumen ±${TOL.volumen} % · °Brix ±${TOL.brix}`,
        10, doc.internal.pageSize.getHeight() - 6);
    }
  });
  doc.save(`Planillas_Jarabes_${hoyISO()}.pdf`);
  toast('PDF generado', 'ok');
});

$('#x_png').addEventListener('click', async () => {
  const l = enRango(); if (!l.length) return toast('No hay registros', 'bad');
  const head = ['N°','Fecha','Producto','Tanque','Un.','Azúcar [Kg]','°Bx JS','Agua [L]',
    'Vol. mín','Vol. teórico','Vol. máx','Vol. real','°Bx real','Estado','Operador'];
  const a = $('#printArea');
  a.innerHTML = `<h2>CORRECCIÓN DE JARABES</h2>
    <div class="meta">${l.length} registros · ${new Date().toLocaleString('es-BO')}</div>
    <table><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>
    ${l.map((r, i) => `<tr>
      <td>${i+1}</td><td>${fecha(r.fecha)}</td><td style="text-align:left"><b>${r.producto}</b></td>
      <td>${r.tanque||''}</td><td>${fmt(r.unidades,0)}</td><td>${fmt(r.azucar,0)}</td>
      <td>${r.brixJS!=null?fmt(r.brixJS,2):'—'}</td>
      <td style="color:#0A6FCB;font-weight:800">${r.agua!=null&&r.agua>0.5?fmt(r.agua,0):'—'}</td>
      <td>${fmt(r.volMin,0)}</td><td style="font-weight:800">${fmt(r.volTeo,0)}</td><td>${fmt(r.volMax,0)}</td>
      <td>${r.volReal!=null?fmt(r.volReal,0):'—'}</td>
      <td>${r.brixReal!=null?fmt(r.brixReal,2):'—'}</td>
      <td style="font-weight:800;color:${r.estado==='ok'?'#0E8F4E':r.estado?'#C2000B':'#98A1AE'}">${r.estado==='ok'?'CONFORME':r.estado?'FUERA':'—'}</td>
      <td>${r.operador||''}</td></tr>`).join('')}
    </tbody></table>`;
  await capturar(a, `Planillas_Jarabes_${hoyISO()}.png`);
  a.innerHTML = '';
});

async function capturar(el, nombre) {
  try {
    const canvas = await html2canvas(el, { backgroundColor: '#ffffff', scale: 2, logging: false });
    canvas.toBlob(b => {
      const u = URL.createObjectURL(b);
      const a = document.createElement('a');
      a.href = u; a.download = nombre; a.click();
      setTimeout(() => URL.revokeObjectURL(u), 4000);
      toast('Imagen generada', 'ok');
    }, 'image/png');
  } catch (e) { console.error(e); toast('No se pudo generar la imagen', 'bad'); }
}

/* ── Respaldo ── */
$('#x_backup').addEventListener('click', () => {
  const b = new Blob([JSON.stringify({ version: 3, exportado: new Date().toISOString(), registros: REGISTROS }, null, 2)],
    { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(b); a.download = `respaldo_jarabes_${hoyISO()}.json`; a.click();
  toast('Respaldo generado', 'ok');
});
$('#x_restore').addEventListener('click', () => $('#x_file').click());
$('#x_file').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (!Array.isArray(d.registros)) throw 0;
    if (!confirm(`Se importarán ${d.registros.length} registros. ¿Continuar?`)) return;
    for (const r of d.registros) { const c = { ...r }; delete c.id; await DB.put(c); }
    REGISTROS = await DB.all(); renderRegistros(); contarExport();
    toast('Respaldo importado', 'ok');
  } catch { toast('Archivo inválido', 'bad'); }
  e.target.value = '';
});
$('#x_borrar').addEventListener('click', async () => {
  if (!confirm('Esto borrará TODOS los registros. ¿Continuar?')) return;
  await DB.clear(); REGISTROS = [];
  renderRegistros(); contarExport(); toast('Registros borrados');
});

/* ══════════════════ 10 · PWA ══════════════════ */

let deferred;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; $('#btnInstall').hidden = false; });
$('#btnInstall').addEventListener('click', async () => {
  if (!deferred) return;
  deferred.prompt(); await deferred.userChoice;
  deferred = null; $('#btnInstall').hidden = true;
});
if ('serviceWorker' in navigator)
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));

/* ══════════════════ 11 · INICIO ══════════════════ */

(async function init() {
  llenarSelects();
  renderTabla();
  try {
    REGISTROS = await DB.all();
    const op = await DB.get('operador');
    if (op && op.v) $('#f_operador').value = op.v;
  } catch (e) { console.warn('IndexedDB no disponible', e); }
  contarExport();
  calc();
})();

window.borrar = borrar;
window.cargar = cargar;
