import { CompanyLogo } from '../brand/company-logo';

/**
 * Pantalla de carga de la primera visita: el logo de Norde con una barra que avanza, hasta que el
 * navegador terminó de bajar los recursos de la página (`load`). Se ve una vez por sesión y no
 * vuelve al navegar dentro del sitio (el layout no se vuelve a montar).
 *
 * La maneja un script en línea, antes de hidratar, que solo cambia `data-splash` en `<html>`: React
 * no ve cambios en el árbol. Tiene salidas de seguridad: sin JS no se muestra, y si el script falla
 * la propia animación la esconde a los pocos segundos.
 */
export function SiteSplash() {
  return (
    <>
      <noscript>
        <style>{'#site-splash{display:none}'}</style>
      </noscript>
      <div id="site-splash" aria-hidden className="site-splash bg-background">
        <div className="site-splash-logo flex flex-col items-center">
          <CompanyLogo placement="splash" fallbackClassName="text-4xl sm:text-5xl" />
          <span className="site-splash-bar bg-border relative mt-7 block h-0.5 w-40 overflow-hidden rounded-full">
            <span className="site-splash-bar-fill bg-primary absolute inset-y-0 left-0 w-2/5 rounded-full" />
          </span>
        </div>
      </div>
      <script dangerouslySetInnerHTML={{ __html: SPLASH_SCRIPT }} />
    </>
  );
}

const SEEN_KEY = 'norde:splash-seen';
/** El mínimo a la vista, para que la animación se llegue a leer y no sea un parpadeo. */
const MIN_MS = 900;
/** El máximo: con una red muy lenta se muestra el sitio igual, aunque falten fotos. */
const MAX_MS = 4500;

/**
 * Corre al parsear el HTML, antes de pintar el contenido. Ya vista en la sesión (o sin
 * `sessionStorage`), se saltea; si no, espera `load` (con mínimo y máximo) y la funde.
 */
const SPLASH_SCRIPT = `(function(){
var d=document.documentElement;
try{if(sessionStorage.getItem('${SEEN_KEY}')){d.setAttribute('data-splash','skip');return;}sessionStorage.setItem('${SEEN_KEY}','1');}catch(e){d.setAttribute('data-splash','skip');return;}
d.setAttribute('data-splash','on');
var t0=Date.now(),done=false;
function hide(){if(done)return;done=true;setTimeout(function(){d.setAttribute('data-splash','done');},Math.max(0,${MIN_MS}-(Date.now()-t0)));}
if(document.readyState==='complete')hide();else window.addEventListener('load',hide,{once:true});
setTimeout(hide,${MAX_MS});
})();`;
