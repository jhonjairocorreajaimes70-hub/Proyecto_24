// js/historias.js
// Historias de 24 horas: subir imagen, guardarla en localStorage, verla y borrarla sola al vencer

// 1. Configuración
const CLAVE_HISTORIAS = 'historias_24h';
const CLAVE_VISTAS = 'historias_vistas';
const MAX_ANCHO = 1080;                 // límite del enunciado
const MAX_ALTO = 1920;
const MAX_ARCHIVO_MB = 20;              // para no intentar procesar archivos gigantes
const MAX_TEXTO_IMAGEN = 900000;        // tamaño máximo (en caracteres) de cada imagen guardada
const TIPOS_PERMITIDOS = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const DURACION_VISTA_MS = 5000;         // cada historia se ve 5 segundos

// Para probar: abre index.html?duracion=20 y las historias nuevas durarán 20 segundos
const segundosPrueba = Number(new URLSearchParams(window.location.search).get('duracion'));
const MODO_PRUEBA = segundosPrueba > 0;
const DURACION_MS = MODO_PRUEBA ? segundosPrueba * 1000 : 24 * 60 * 60 * 1000;

// 2. Elementos de la página
const barra = document.querySelector('#barra-historias');
const botonAgregar = document.querySelector('#btn-agregar');
const inputImagen = document.querySelector('#input-imagen');
const zonaAviso = document.querySelector('#aviso');
const sinHistorias = document.querySelector('#sin-historias');
const visor = document.querySelector('#visor');
const visorCaja = document.querySelector('#visor-caja');
const visorProgreso = document.querySelector('#visor-progreso');
const visorImagen = document.querySelector('#visor-imagen');
const visorInfo = document.querySelector('#visor-info');
const visorExpira = document.querySelector('#visor-expira');

// 3. Estado
let historias = [];          // historias vigentes, de la más vieja a la más nueva
let cola = [];               // ids de las historias que se están viendo en el visor
let posicion = -1;           // cuál de la cola se muestra
let visorAbierto = false;
let temporizadorVista = null;
let procesando = false;      // evita subir dos imágenes a la vez

// 4. Leer y guardar en localStorage (todo con try/catch por si el navegador no deja)
function esHistoriaValida(h) {
  return Boolean(h) &&
    typeof h.id === 'string' &&
    typeof h.imagen === 'string' && h.imagen.startsWith('data:image/') && // así nunca se usa otra cosa como src
    typeof h.creada === 'number' &&
    typeof h.expira === 'number';
}

function leerHistorias() {
  try {
    const datos = JSON.parse(localStorage.getItem(CLAVE_HISTORIAS));
    return Array.isArray(datos) ? datos.filter(esHistoriaValida) : [];
  } catch (error) {
    return [];
  }
}

function guardarHistorias(lista) {
  try {
    localStorage.setItem(CLAVE_HISTORIAS, JSON.stringify(lista));
    return true;
  } catch (error) {
    return false; // casi siempre: se llenó el espacio del navegador
  }
}

function leerVistas() {
  try {
    const datos = JSON.parse(localStorage.getItem(CLAVE_VISTAS));
    return Array.isArray(datos) ? datos : [];
  } catch (error) {
    return [];
  }
}

function guardarVistas(lista) {
  try {
    localStorage.setItem(CLAVE_VISTAS, JSON.stringify(lista));
  } catch (error) {
    // si no se puede guardar, solo se pierde el color gris de "ya vista"
  }
}

// 5. Formato de tiempos
function textoDuracion(ms) {
  if (ms < 60000) return Math.max(1, Math.ceil(ms / 1000)) + ' s';
  const minutos = Math.floor(ms / 60000);
  if (minutos < 60) return minutos + ' min';
  return Math.floor(minutos / 60) + ' h ' + (minutos % 60) + ' min';
}

function textoHace(creada) {
  const ms = Date.now() - creada;
  return ms < 60000 ? 'Ahora' : 'Hace ' + textoDuracion(ms);
}

// 6. Mensajes
function mostrarAviso(texto, tipo) {
  zonaAviso.innerHTML = '';
  if (!texto) return;
  const aviso = document.createElement('div');
  aviso.className = 'alert alert-' + tipo + ' mb-0 py-2';
  aviso.textContent = texto;
  zonaAviso.appendChild(aviso);
}

// 7. Dibujar la barra de historias
function crearItem(historia, indice, vistas) {
  const boton = document.createElement('button');
  boton.type = 'button';
  boton.className = 'historia-item' + (vistas.includes(historia.id) ? ' vista' : '');
  boton.dataset.id = historia.id;
  boton.dataset.creada = historia.creada;
  boton.setAttribute('aria-label', 'Ver historia ' + (indice + 1));

  const anillo = document.createElement('span');
  anillo.className = 'anillo';
  const imagen = document.createElement('img');
  imagen.src = historia.imagen;
  imagen.alt = '';
  anillo.appendChild(imagen);

  const hora = document.createElement('span');
  hora.className = 'historia-hora';
  hora.textContent = textoHace(historia.creada);

  boton.appendChild(anillo);
  boton.appendChild(hora);
  return boton;
}

function dibujarBarra() {
  barra.querySelectorAll('.historia-item').forEach(function (item) { item.remove(); });
  const vistas = leerVistas();
  historias.forEach(function (historia, indice) {
    barra.appendChild(crearItem(historia, indice, vistas));
  });
  sinHistorias.classList.toggle('d-none', historias.length > 0);
}

// "Hace 5 min" cambia con el tiempo: se actualiza sin volver a dibujar todo
function actualizarEtiquetas() {
  barra.querySelectorAll('.historia-item').forEach(function (item) {
    item.querySelector('.historia-hora').textContent = textoHace(Number(item.dataset.creada));
  });
}

// 8. Borrado automático: quita las vencidas y avisa a la pantalla si algo cambió
function sincronizar() {
  const guardadas = leerHistorias();
  const vigentes = guardadas
    .filter(function (h) { return h.expira > Date.now(); })
    .sort(function (a, b) { return a.creada - b.creada; });

  // Si había vencidas, se borran también del almacenamiento
  if (vigentes.length !== guardadas.length) {
    guardarHistorias(vigentes);
  }

  const cambio = vigentes.length !== historias.length ||
    vigentes.some(function (h, i) { return h.id !== historias[i].id; });
  historias = vigentes;

  if (cambio) {
    // Las marcas de "vista" de historias que ya no existen se limpian
    const ids = vigentes.map(function (h) { return h.id; });
    const vistas = leerVistas();
    const vistasVigentes = vistas.filter(function (id) { return ids.includes(id); });
    if (vistasVigentes.length !== vistas.length) guardarVistas(vistasVigentes);

    dibujarBarra();
    if (visorAbierto) revisarVisor();
  }
}

// 9. Visor
function historiaDe(id) {
  return historias.find(function (h) { return h.id === id; });
}

function dibujarProgreso() {
  visorProgreso.innerHTML = '';
  cola.forEach(function (id, i) {
    const segmento = document.createElement('div');
    segmento.className = 'segmento' + (i < posicion ? ' lleno' : '') + (i === posicion ? ' activo' : '');
    // La animación de llenado vive en ::after; la duración le llega con una variable de CSS
    if (i === posicion) segmento.style.setProperty('--duracion', DURACION_VISTA_MS + 'ms');
    visorProgreso.appendChild(segmento);
  });
}

function actualizarTextoVisor() {
  const historia = historiaDe(cola[posicion]);
  if (!historia) return;
  visorInfo.textContent = textoHace(historia.creada) + ' · ' + (posicion + 1) + ' de ' + cola.length;
  visorExpira.textContent = 'Desaparece en ' + textoDuracion(historia.expira - Date.now());
}

function marcarVista(id) {
  const vistas = leerVistas();
  if (!vistas.includes(id)) {
    vistas.push(id);
    guardarVistas(vistas);
  }
}

function mostrarHistoria(indice) {
  clearTimeout(temporizadorVista);
  posicion = indice;
  const historia = historiaDe(cola[posicion]);
  if (!historia) {
    cerrarVisor();
    return;
  }

  visorImagen.src = historia.imagen;
  dibujarProgreso();
  actualizarTextoVisor();
  marcarVista(historia.id);
  temporizadorVista = setTimeout(siguiente, DURACION_VISTA_MS);
}

function abrirVisor(id) {
  cola = historias.map(function (h) { return h.id; });
  const indice = cola.indexOf(id);
  if (indice === -1) return;

  visorAbierto = true;
  visor.classList.remove('d-none');
  document.body.classList.add('visor-abierto');
  mostrarHistoria(indice);
}

function cerrarVisor() {
  clearTimeout(temporizadorVista);
  visorAbierto = false;
  visor.classList.add('d-none');
  document.body.classList.remove('visor-abierto');
  visorImagen.removeAttribute('src');
  dibujarBarra(); // para que las historias vistas se pongan en gris
}

function siguiente() {
  if (posicion < cola.length - 1) {
    mostrarHistoria(posicion + 1);
  } else {
    cerrarVisor();
  }
}

function anterior() {
  mostrarHistoria(Math.max(0, posicion - 1));
}

// Si una historia vence o se elimina mientras se está viendo, el visor se acomoda
function revisarVisor() {
  const idActual = cola[posicion];
  const longitudAntes = cola.length;
  cola = cola.filter(function (id) { return Boolean(historiaDe(id)); });

  if (cola.length === 0) {
    cerrarVisor();
    return;
  }

  const nueva = cola.indexOf(idActual);
  if (nueva === -1) {
    mostrarHistoria(Math.min(posicion, cola.length - 1));
  } else if (cola.length !== longitudAntes) {
    posicion = nueva;
    mostrarHistoria(posicion);
  } else {
    actualizarTextoVisor();
  }
}

function eliminarActual() {
  const id = cola[posicion];
  if (!id || !confirm('¿Eliminar esta historia?')) return;
  guardarHistorias(historias.filter(function (h) { return h.id !== id; }));
  sincronizar();
}

// 10. Subir una imagen: validar, reducir a 1080x1920 como máximo, comprimir y guardar
function cargarImagen(archivo) {
  return new Promise(function (resolver, rechazar) {
    const direccion = URL.createObjectURL(archivo);
    const imagen = new Image();
    imagen.onload = function () {
      URL.revokeObjectURL(direccion);
      resolver(imagen);
    };
    imagen.onerror = function () {
      URL.revokeObjectURL(direccion);
      rechazar(new Error('No se pudo leer la imagen. Puede estar dañada.'));
    };
    imagen.src = direccion;
  });
}

async function procesarImagen(archivo) {
  const imagen = await cargarImagen(archivo);

  // Se reduce manteniendo la proporción; nunca se agranda una imagen pequeña
  const factor = Math.min(1, MAX_ANCHO / imagen.naturalWidth, MAX_ALTO / imagen.naturalHeight);
  const ancho = Math.max(1, Math.round(imagen.naturalWidth * factor));
  const alto = Math.max(1, Math.round(imagen.naturalHeight * factor));

  const lienzo = document.createElement('canvas');
  lienzo.width = ancho;
  lienzo.height = alto;
  const dibujo = lienzo.getContext('2d');
  dibujo.fillStyle = '#ffffff'; // los PNG transparentes quedarían negros al pasar a JPEG
  dibujo.fillRect(0, 0, ancho, alto);
  dibujo.drawImage(imagen, 0, 0, ancho, alto);

  // JPEG ocupa mucho menos que PNG: se baja la calidad hasta que quepa en el límite
  let resultado = '';
  for (const calidad of [0.85, 0.7, 0.55, 0.4]) {
    resultado = lienzo.toDataURL('image/jpeg', calidad);
    if (resultado.length <= MAX_TEXTO_IMAGEN) break;
  }
  return resultado;
}

async function subirImagen(archivo) {
  if (procesando) return;

  if (!TIPOS_PERMITIDOS.includes(archivo.type)) {
    mostrarAviso('Ese archivo no es una imagen válida. Usa JPG, PNG, WEBP o GIF.', 'danger');
    return;
  }
  if (archivo.size > MAX_ARCHIVO_MB * 1024 * 1024) {
    mostrarAviso('La imagen pesa más de ' + MAX_ARCHIVO_MB + ' MB. Elige una más liviana.', 'danger');
    return;
  }

  procesando = true;
  botonAgregar.disabled = true;
  mostrarAviso('Procesando imagen...', 'info');

  try {
    const imagen = await procesarImagen(archivo);
    const ahora = Date.now();
    const nueva = {
      id: ahora + '-' + Math.random().toString(36).slice(2, 8),
      imagen: imagen,
      creada: ahora,
      expira: ahora + DURACION_MS
    };

    // Se parte de lo que realmente hay guardado (otra pestaña pudo haber cambiado algo)
    const vigentes = leerHistorias().filter(function (h) { return h.expira > ahora; });
    vigentes.push(nueva);

    if (guardarHistorias(vigentes)) {
      mostrarAviso('', 'info');
      sincronizar();
      barra.scrollTo({ left: barra.scrollWidth, behavior: 'smooth' }); // se ve la historia nueva
    } else {
      mostrarAviso('No hay espacio en el navegador (límite de unos 5 MB). Elimina una historia o espera a que venza.', 'danger');
    }
  } catch (error) {
    mostrarAviso(error.message, 'danger');
  } finally {
    procesando = false;
    botonAgregar.disabled = false;
  }
}

// 11. Eventos
botonAgregar.addEventListener('click', function () {
  inputImagen.click(); // abre el selector de archivos
});

inputImagen.addEventListener('change', function () {
  const archivo = inputImagen.files[0];
  inputImagen.value = ''; // permite volver a elegir la misma imagen
  if (archivo) subirImagen(archivo);
});

// Un solo escuchador en la barra sirve para todas las historias
barra.addEventListener('click', function (evento) {
  const item = evento.target.closest('.historia-item');
  if (item) abrirVisor(item.dataset.id);
});

document.querySelector('#btn-cerrar').addEventListener('click', cerrarVisor);
document.querySelector('#btn-eliminar').addEventListener('click', eliminarActual);

// Teclado: flechas para moverse, Escape para cerrar
document.addEventListener('keydown', function (evento) {
  if (!visorAbierto) return;
  if (evento.key === 'ArrowRight') siguiente();
  else if (evento.key === 'ArrowLeft') anterior();
  else if (evento.key === 'Escape') cerrarVisor();
});

// Tocar o deslizar sobre el visor (funciona con dedo y con mouse)
let inicioX = 0;
let inicioY = 0;

visorCaja.addEventListener('pointerdown', function (evento) {
  inicioX = evento.clientX;
  inicioY = evento.clientY;
});

visorCaja.addEventListener('pointerup', function (evento) {
  if (evento.target.closest('button')) return; // los botones hacen lo suyo
  const dx = evento.clientX - inicioX;
  const dy = evento.clientY - inicioY;

  if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
    if (dx < 0) siguiente(); else anterior();       // deslizar a la izquierda = siguiente
  } else if (dy > 80 && Math.abs(dy) > Math.abs(dx)) {
    cerrarVisor();                                    // deslizar hacia abajo = cerrar
  } else if (Math.abs(dx) < 10 && Math.abs(dy) < 10) {
    // Un toque: el tercio izquierdo vuelve atrás, el resto avanza
    const caja = visorCaja.getBoundingClientRect();
    if (evento.clientX - caja.left < caja.width / 3) anterior(); else siguiente();
  }
});

// Si se cambian las historias en otra pestaña, esta se actualiza
window.addEventListener('storage', function (evento) {
  if (evento.key === CLAVE_HISTORIAS || evento.key === null) sincronizar();
});

// Cada segundo: borra las vencidas y refresca los textos de tiempo
setInterval(function () {
  sincronizar();
  actualizarEtiquetas();
  if (visorAbierto) actualizarTextoVisor();
}, 1000);

// 12. Al abrir la página
document.querySelector('#texto-duracion').textContent = MODO_PRUEBA ? textoDuracion(DURACION_MS) : '24 horas';
if (MODO_PRUEBA) {
  const insignia = document.querySelector('#insignia-prueba');
  insignia.textContent = 'Modo prueba: duran ' + textoDuracion(DURACION_MS);
  insignia.classList.remove('d-none');
}
sincronizar();
dibujarBarra();
