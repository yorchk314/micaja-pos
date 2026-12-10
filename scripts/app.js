'use strict';
/* MiCaja POS - lógica de interfaz (front-end) conectada a Supabase (con respaldo en localStorage). */

// ============================================================================
// CONFIGURACIÓN DE SUPABASE
// Pega aquí la URL y la clave pública (anon key) de tu proyecto en Supabase:
// Supabase Dashboard > Project Settings > API
// ============================================================================
const SUPABASE_URL = 'https://hfthdnveskofdbaiyyci.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_8jgHujhLX4_tuqSQZU4v4Q__Nh5vBqe';

const SUPABASE_BASE = SUPABASE_URL.replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');
const usaSupabase = SUPABASE_BASE.startsWith('https://') && !SUPABASE_ANON_KEY.startsWith('PEGA_AQUI');

const K = { prod: 'mc_productos', cli: 'mc_clientes', ven: 'mc_ventas', usr: 'mc_usuarios', ses: 'mc_sesion' };
const $ = (s, r = document) => r.querySelector(s);
const LS = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v === null ? d : v; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sin almacenamiento */ } }
};
const money = n => Number(n).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hoyISO = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/* Cliente ligero para la API REST de Supabase (PostgREST) */
async function sbFetch(path, options = {}) {
  const headers = {
    apikey: SUPABASE_ANON_KEY,
    'Content-Type': 'application/json',
    ...(!SUPABASE_ANON_KEY.startsWith('sb_') ? { Authorization: 'Bearer ' + SUPABASE_ANON_KEY } : {}),
    ...options.headers
  };
  const res = await fetch(`${SUPABASE_BASE}/rest/v1/${path}`, { ...options, headers });
  if (!res.ok) {
    const detalle = await res.text();
    throw new Error(`Supabase (${res.status}): ${detalle}`);
  }
  if (res.status === 204) return null;
  const texto = await res.text();
  return texto ? JSON.parse(texto) : null;
}

/* Capa unificada de datos: usa Supabase si está configurado, o localStorage como respaldo */
const DB = {
  async buscarUsuario(correo, clave) {
    if (!usaSupabase) {
      return LS.get(K.usr, []).find(x => x.correo === correo && x.clave === clave) || null;
    }
    const rows = await sbFetch(`usuarios?correo=eq.${encodeURIComponent(correo)}&clave=eq.${encodeURIComponent(clave)}&select=correo,nombre,negocio`);
    return rows[0] || null;
  },
  async existeUsuario(correo) {
    if (!usaSupabase) {
      return LS.get(K.usr, []).some(u => u.correo === correo);
    }
    const rows = await sbFetch(`usuarios?correo=eq.${encodeURIComponent(correo)}&select=correo`);
    return rows.length > 0;
  },
  async crearUsuario(usuario) {
    if (!usaSupabase) {
      const us = LS.get(K.usr, []);
      us.push(usuario);
      LS.set(K.usr, us);
      return;
    }
    await sbFetch('usuarios', { method: 'POST', body: JSON.stringify(usuario) });
  },
  async enviarContacto(datos) {
    if (!usaSupabase) return false;
    await sbFetch('mensajes_contacto', { method: 'POST', body: JSON.stringify(datos) });
    return true;
  },
  async listarProductos() {
    if (!usaSupabase) return LS.get(K.prod, []);
    return await sbFetch('productos?select=sku,nombre,cat,precio,stock&order=nombre.asc');
  },
  async crearProducto(prod) {
    if (!usaSupabase) {
      const ps = LS.get(K.prod, []);
      ps.push(prod);
      LS.set(K.prod, ps);
      return;
    }
    await sbFetch('productos', { method: 'POST', body: JSON.stringify(prod) });
  },
  async eliminarProducto(sku) {
    if (!usaSupabase) {
      LS.set(K.prod, LS.get(K.prod, []).filter(p => p.sku !== sku));
      return;
    }
    await sbFetch(`productos?sku=eq.${encodeURIComponent(sku)}`, { method: 'DELETE' });
  },
  async listarClientes() {
    if (!usaSupabase) return LS.get(K.cli, []);
    return await sbFetch('clientes?select=id,nombre,tel,correo&order=id.asc');
  },
  async crearCliente(cliente) {
    if (!usaSupabase) {
      const l = LS.get(K.cli, []);
      l.push(cliente);
      LS.set(K.cli, l);
      return;
    }
    await sbFetch('clientes', { method: 'POST', body: JSON.stringify(cliente) });
  },
  async eliminarCliente(idOrIndex) {
    if (!usaSupabase) {
      const l = LS.get(K.cli, []);
      l.splice(idOrIndex, 1);
      LS.set(K.cli, l);
      return;
    }
    await sbFetch(`clientes?id=eq.${encodeURIComponent(idOrIndex)}`, { method: 'DELETE' });
  },
  async listarVentas(conItems = false) {
    if (!usaSupabase) return LS.get(K.ven, []);
    const select = conItems
      ? 'id,fecha,metodo,total,venta_items(producto_sku,nombre,precio,cant)'
      : 'id,fecha,metodo,total';
    const rows = await sbFetch(`ventas?select=${select}&order=id.asc`);
    return rows.map(v => ({
      ...v,
      total: Number(v.total),
      items: v.venta_items || []
    }));
  },
  async registrarVenta({ fecha, metodo, total, carrito, productosActuales }) {
    if (!usaSupabase) {
      const ventas = LS.get(K.ven, []), prods = LS.get(K.prod, []);
      const id = (ventas.at(-1)?.id || 0) + 1;
      ventas.push({
        id,
        fecha,
        metodo,
        items: carrito.map(({ sku, nombre, precio, cant }) => ({ sku, nombre, precio, cant })),
        total
      });
      carrito.forEach(i => { const p = prods.find(x => x.sku === i.sku); if (p) p.stock -= i.cant; });
      LS.set(K.ven, ventas);
      LS.set(K.prod, prods);
      return id;
    }
    const [venta] = await sbFetch('ventas', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ fecha, metodo, total })
    });
    const items = carrito.map(i => ({
      venta_id: venta.id,
      producto_sku: i.sku,
      nombre: i.nombre,
      precio: i.precio,
      cant: i.cant
    }));
    await sbFetch('venta_items', { method: 'POST', body: JSON.stringify(items) });
    for (const i of carrito) {
      const p = productosActuales.find(x => x.sku === i.sku);
      if (p) {
        const nuevoStock = Math.max(0, p.stock - i.cant);
        await sbFetch(`productos?sku=eq.${encodeURIComponent(i.sku)}`, {
          method: 'PATCH',
          body: JSON.stringify({ stock: nuevoStock })
        });
      }
    }
    return venta.id;
  }
};

function sembrar() {
  if (usaSupabase) return;
  if (!LS.get(K.prod)) LS.set(K.prod, [
    { sku: 'BEB-001', nombre: 'Refresco 600 ml', cat: 'Bebidas', precio: 18, stock: 40 },
    { sku: 'BEB-002', nombre: 'Agua 1 L', cat: 'Bebidas', precio: 12, stock: 60 },
    { sku: 'BOT-001', nombre: 'Papas fritas', cat: 'Botanas', precio: 22, stock: 25 },
    { sku: 'BOT-002', nombre: 'Galletas', cat: 'Botanas', precio: 15, stock: 4 },
    { sku: 'ABA-001', nombre: 'Arroz 1 kg', cat: 'Abarrotes', precio: 28, stock: 18 },
    { sku: 'ABA-002', nombre: 'Frijol 1 kg', cat: 'Abarrotes', precio: 35, stock: 3 },
    { sku: 'PAP-001', nombre: 'Cuaderno', cat: 'Papelería', precio: 32, stock: 20 }
  ]);
  if (!LS.get(K.cli)) LS.set(K.cli, [{ nombre: 'María López', tel: '4921234567', correo: 'maria@correo.com' }]);
  if (!LS.get(K.usr)) LS.set(K.usr, [{ correo: 'demo@micaja.mx', clave: 'Demo1234', nombre: 'Usuario Demo', negocio: 'Abarrotes Demo' }]);
  if (!LS.get(K.ven)) {
    const metodos = ['Efectivo', 'Tarjeta', 'Transferencia'], ps = LS.get(K.prod), v = [];
    for (let i = 0; i < 28; i++) {
      const d = new Date(); d.setDate(d.getDate() - (i % 7));
      const p = ps[(i * 3) % ps.length], c = 1 + (i % 3);
      v.push({ id: i + 1, fecha: hoyISO(d), metodo: metodos[i % 3], items: [{ sku: p.sku, nombre: p.nombre, precio: p.precio, cant: c }], total: p.precio * c });
    }
    LS.set(K.ven, v);
  }
}
function mensaje(el, txt, tipo) { if (!el) return; el.textContent = txt; el.className = 'msg ' + (tipo || ''); }

/* Validación general: HTML5 (required, pattern, min, max...) + reglas extra en JS */
function activarValidacion(form, onOk) {
  const campos = [...form.elements].filter(e => e.name || e.id);
  campos.forEach(c => c.addEventListener('input', () => {
    c.classList.toggle('invalido', !c.checkValidity() && c.value !== '');
    c.classList.toggle('valido', c.checkValidity() && c.value !== '');
  }));
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (!form.checkValidity()) {
      campos.forEach(c => c.classList.toggle('invalido', !c.checkValidity()));
      form.reportValidity();
      return;
    }
    await onOk(new FormData(form), form);
  });
}

/* ---------- páginas ---------- */
const paginas = {
  index() {
    const f = $('#form-login'), msg = $('#msg-login');
    if (new URLSearchParams(location.search).get('ok')) mensaje(msg, 'Cuenta creada. Ya puedes iniciar sesión.', 'ok');
    activarValidacion(f, async d => {
      try {
        const u = await DB.buscarUsuario(d.get('correo').toLowerCase(), d.get('clave'));
        if (!u) return mensaje(msg, 'Correo o contraseña incorrectos.', 'error');
        LS.set(K.ses, { correo: u.correo, nombre: u.nombre, negocio: u.negocio });
        location.href = 'dashboard.html';
      } catch (err) {
        console.error(err);
        mensaje(msg, 'Error al conectar con la base de datos.', 'error');
      }
    });
  },
  registro() {
    const f = $('#form-registro'), msg = $('#msg-reg'), plan = new URLSearchParams(location.search).get('plan');
    if (plan) { const r = f.querySelector(`input[name=plan][value="${plan}"]`); if (r) r.checked = true; }
    const c1 = $('#reg-clave'), c2 = $('#reg-clave2');
    const comparar = () => c2.setCustomValidity(c1.value === c2.value ? '' : 'Las contraseñas no coinciden');
    c1.addEventListener('input', comparar); c2.addEventListener('input', comparar);
    f.addEventListener('submit', comparar, true);
    activarValidacion(f, async d => {
      try {
        const correo = d.get('correo').toLowerCase();
        if (await DB.existeUsuario(correo)) return mensaje(msg, 'Ese correo ya está registrado.', 'error');
        await DB.crearUsuario({
          correo,
          clave: d.get('clave'),
          nombre: d.get('nombre').trim(),
          negocio: d.get('negocio').trim(),
          giro: d.get('giro'),
          rfc: d.get('rfc') || null,
          tel: d.get('tel'),
          plan: d.get('plan')
        });
        location.href = 'index.html?ok=1';
      } catch (err) {
        console.error(err);
        mensaje(msg, 'No se pudo crear la cuenta en la base de datos.', 'error');
      }
    });
  },
  contacto() {
    const t = $('#mensaje'), c = $('#contador'), msg = $('#msg-con');
    t.addEventListener('input', () => { c.textContent = t.value.length + '/300'; });
    activarValidacion($('#form-contacto'), async (d, f) => {
      try {
        const guardadoEnBD = await DB.enviarContacto({
          nombre: d.get('nombre').trim(),
          correo: d.get('correo').trim(),
          asunto: d.get('asunto'),
          mensaje: d.get('mensaje').trim()
        });
        mensaje(msg, guardadoEnBD ? 'Mensaje guardado en la base de datos. Te responderemos pronto.' : 'Mensaje enviado (simulado). Te responderemos pronto.', 'ok');
        f.reset();
        c.textContent = '0/300';
      } catch (err) {
        console.error(err);
        mensaje(msg, 'No se pudo enviar el mensaje.', 'error');
      }
    });
  },
  planes() {},
  async dashboard() {
    try {
      const [v, prods, clis] = await Promise.all([DB.listarVentas(false), DB.listarProductos(), DB.listarClientes()]);
      const hoy = v.filter(x => x.fecha === hoyISO());
      $('#st-hoy').textContent = money(hoy.reduce((s, x) => s + Number(x.total), 0));
      $('#st-tickets').textContent = hoy.length;
      $('#st-bajo').textContent = prods.filter(p => p.stock <= 5).length;
      $('#st-cli').textContent = clis.length;
      $('#tb-ultimas').innerHTML = v.slice(-6).reverse().map(x => `<tr><td>#${x.id}</td><td>${x.fecha}</td><td>${esc(x.metodo)}</td><td>${money(x.total)}</td></tr>`).join('') || '<tr><td colspan="4" class="nota">Aún no hay ventas.</td></tr>';
    } catch (err) {
      console.error(err);
      $('#tb-ultimas').innerHTML = '<tr><td colspan="4" class="msg error">Error al cargar datos de la base de datos.</td></tr>';
    }
  },
  async ventas() {
    let carrito = [], productosCache = [];
    const cat = $('#catalogo'), tb = $('#tb-carrito'), msg = $('#msg-cobro');
    const total = () => carrito.reduce((s, i) => s + i.precio * i.cant, 0);
    function pintarCatalogo() {
      const q = $('#buscar').value.toLowerCase();
      cat.innerHTML = productosCache.filter(p => (p.nombre + p.sku).toLowerCase().includes(q)).map(p =>
        `<button type="button" class="prod-btn${p.stock < 1 ? ' agotado' : ''}" data-sku="${esc(p.sku)}"${p.stock < 1 ? ' disabled' : ''}>${esc(p.nombre)}<small>${money(p.precio)} · ${p.stock} pzas</small></button>`).join('') || '<p class="nota">Sin resultados.</p>';
    }
    async function cargarCatalogo() {
      productosCache = await DB.listarProductos();
      pintarCatalogo();
    }
    function pintarCarrito() {
      tb.innerHTML = carrito.map((i, n) => `<tr><td>${esc(i.nombre)}</td><td><input type="number" min="1" max="${i.max}" value="${i.cant}" data-n="${n}" aria-label="Cantidad"></td><td>${money(i.precio * i.cant)}</td><td><button type="button" class="btn btn-sec" data-q="${n}" aria-label="Quitar">✕</button></td></tr>`).join('') || '<tr><td colspan="4" class="nota">Agrega productos del catálogo.</td></tr>';
      const t = total();
      $('#t-sub').textContent = money(t / 1.16); $('#t-iva').textContent = money(t - t / 1.16); $('#t-total').textContent = money(t);
      cambio();
    }
    function cambio() {
      const rec = parseFloat($('#recibido').value) || 0;
      $('#t-cambio').textContent = money(Math.max(0, rec - total()));
    }
    cat.addEventListener('click', e => {
      const b = e.target.closest('.prod-btn'); if (!b) return;
      const p = productosCache.find(x => x.sku === b.dataset.sku);
      if (!p) return;
      const it = carrito.find(x => x.sku === p.sku);
      if (it) { if (it.cant < p.stock) it.cant++; } else carrito.push({ sku: p.sku, nombre: p.nombre, precio: Number(p.precio), cant: 1, max: p.stock });
      pintarCarrito();
    });
    tb.addEventListener('input', e => { if (e.target.dataset.n === undefined) return; const i = carrito[e.target.dataset.n]; i.cant = Math.min(i.max, Math.max(1, parseInt(e.target.value) || 1)); pintarCarrito(); });
    tb.addEventListener('click', e => { const q = e.target.dataset.q; if (q !== undefined) { carrito.splice(q, 1); pintarCarrito(); } });
    $('#buscar').addEventListener('input', pintarCatalogo);
    $('#recibido').addEventListener('input', cambio);
    $('#metodo').addEventListener('change', e => { $('#lbl-recibido').style.display = e.target.value === 'Efectivo' ? '' : 'none'; });
    $('#vaciar').addEventListener('click', () => { carrito = []; pintarCarrito(); mensaje(msg, ''); });
    $('#form-cobro').addEventListener('submit', async e => {
      e.preventDefault();
      if (!carrito.length) return mensaje(msg, 'El carrito está vacío.', 'error');
      const metodo = $('#metodo').value, rec = parseFloat($('#recibido').value) || 0, t = total();
      if (metodo === 'Efectivo' && rec < t) return mensaje(msg, 'El efectivo recibido es menor al total.', 'error');
      try {
        const id = await DB.registrarVenta({
          fecha: hoyISO(),
          metodo,
          total: t,
          carrito,
          productosActuales: productosCache
        });
        mensaje(msg, `Venta #${id} registrada por ${money(t)}.`, 'ok');
        carrito = []; $('#recibido').value = '';
        await cargarCatalogo();
        pintarCarrito();
      } catch (err) {
        console.error(err);
        mensaje(msg, 'Error al registrar la venta.', 'error');
      }
    });
    try { await cargarCatalogo(); } catch (err) { console.error(err); mensaje(msg, 'Error al cargar productos de la base de datos.', 'error'); }
    pintarCarrito();
  },
  async productos() {
    const tb = $('#tb-prod'), msg = $('#msg-prod'), f = $('#form-prod');
    let productosCache = [];
    function pintar() {
      const q = $('#filtro').value.toLowerCase();
      tb.innerHTML = productosCache.filter(p => (p.nombre + p.sku).toLowerCase().includes(q)).map(p =>
        `<tr><td>${esc(p.sku)}</td><td>${esc(p.nombre)}</td><td>${esc(p.cat)}</td><td>${money(p.precio)}</td><td class="${p.stock <= 5 ? 'bajo' : ''}">${p.stock}</td><td><button class="btn btn-sec" data-del="${esc(p.sku)}">Eliminar</button></td></tr>`).join('');
    }
    async function cargar() {
      productosCache = await DB.listarProductos();
      pintar();
    }
    $('#filtro').addEventListener('input', pintar);
    tb.addEventListener('click', async e => {
      const s = e.target.dataset.del;
      if (s && confirm('¿Eliminar ' + s + '?')) {
        try {
          await DB.eliminarProducto(s);
          await cargar();
        } catch (err) {
          console.error(err);
          mensaje(msg, 'No se pudo eliminar el producto.', 'error');
        }
      }
    });
    f.elements.sku.addEventListener('input', e => e.target.setCustomValidity(productosCache.some(p => p.sku === e.target.value) ? 'Ese SKU ya existe' : ''));
    activarValidacion(f, async (d, form) => {
      try {
        await DB.crearProducto({ sku: d.get('sku'), nombre: d.get('nombre').trim(), cat: d.get('cat'), precio: parseFloat(d.get('precio')), stock: parseInt(d.get('stock')) });
        form.reset(); mensaje(msg, 'Producto guardado.', 'ok');
        await cargar();
      } catch (err) {
        console.error(err);
        mensaje(msg, 'No se pudo guardar el producto (verifica que el SKU no esté repetido).', 'error');
      }
    });
    try { await cargar(); } catch (err) { console.error(err); mensaje(msg, 'Error al cargar productos de la base de datos.', 'error'); }
  },
  async clientes() {
    const tb = $('#tb-cli'), f = $('#form-cli'), msg = $('#msg-cli');
    async function pintar() {
      const lista = await DB.listarClientes();
      tb.innerHTML = lista.map((c, i) => `<tr><td>${esc(c.nombre)}</td><td>${esc(c.tel)}</td><td>${esc(c.correo || '—')}</td><td><button class="btn btn-sec" data-del="${c.id ?? i}">Eliminar</button></td></tr>`).join('');
    }
    tb.addEventListener('click', async e => {
      const id = e.target.dataset.del;
      if (id !== undefined && confirm('¿Eliminar este cliente?')) {
        try {
          await DB.eliminarCliente(id);
          await pintar();
        } catch (err) {
          console.error(err);
          mensaje(msg, 'No se pudo eliminar el cliente.', 'error');
        }
      }
    });
    activarValidacion(f, async (d, form) => {
      try {
        await DB.crearCliente({ nombre: d.get('nombre').trim(), tel: d.get('tel'), correo: d.get('correo') || null });
        form.reset(); mensaje(msg, 'Cliente guardado.', 'ok');
        await pintar();
      } catch (err) {
        console.error(err);
        mensaje(msg, 'No se pudo guardar el cliente.', 'error');
      }
    });
    try { await pintar(); } catch (err) { console.error(err); mensaje(msg, 'Error al cargar clientes de la base de datos.', 'error'); }
  },
  async reportes() {
    try {
      const v = await DB.listarVentas(true), dias = [];
      for (let i = 6; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); dias.push(hoyISO(d)); }
      const tot = dias.map(d => v.filter(x => x.fecha === d).reduce((s, x) => s + Number(x.total), 0)), max = Math.max(...tot, 1);
      $('#grafica').innerHTML = dias.map((d, i) => `<div class="barra" style="height:${Math.max(2, tot[i] / max * 100)}%"><span>${Math.round(tot[i])}</span><em>${d.slice(5)}</em></div>`).join('');
      const por = {}; v.forEach(x => { por[x.metodo] = por[x.metodo] || { n: 0, t: 0 }; por[x.metodo].n++; por[x.metodo].t += Number(x.total); });
      $('#tb-metodo').innerHTML = Object.entries(por).map(([m, o]) => `<tr><td>${esc(m)}</td><td>${o.n}</td><td>${money(o.t)}</td></tr>`).join('');
      const un = {}; v.forEach(x => (x.items || []).forEach(i => { un[i.nombre] = (un[i.nombre] || 0) + i.cant; }));
      $('#tb-top').innerHTML = Object.entries(un).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([n, c]) => `<tr><td>${esc(n)}</td><td>${c}</td></tr>`).join('');
      $('#exportar').addEventListener('click', () => {
        const filas = ['folio,fecha,metodo,total', ...v.map(x => [x.id, x.fecha, x.metodo, x.total].join(','))];
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([filas.join('\n')], { type: 'text/csv' })); a.download = 'ventas.csv'; a.click();
      });
    } catch (err) {
      console.error(err);
      $('#grafica').innerHTML = '<p class="msg error">Error al cargar datos de la base de datos.</p>';
    }
  }
};

document.addEventListener('DOMContentLoaded', () => {
  sembrar();
  const b = document.body, ses = LS.get(K.ses);
  if (b.dataset.privada) {
    if (!ses) { location.href = 'index.html'; return; }
    $('#usuario').textContent = ses.nombre + ' · ' + ses.negocio;
    $('#salir').addEventListener('click', e => { e.preventDefault(); try { localStorage.removeItem(K.ses); } catch (x) { } location.href = 'index.html'; });
  }
  (paginas[b.dataset.page] || (() => { }))();
});
