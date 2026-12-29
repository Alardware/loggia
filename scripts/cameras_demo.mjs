/* Les caméras de la démo en ligne montrent une image (ADR 0416).
 *
 * `CamLive` ne rend rien quand il n'a pas de Home Assistant : c'est le cas de la démo. Ce greffon y met `CameraDemo`
 * (`site/_cameras.jsx`), dans la construction « demo » seulement. `src/` ne change pas : le paquet que HACS livre reste
 * le même, sans ces images ni ce code. */
import { join } from 'node:path';

const REPERE = "if (mode === 'off') return null;";

/** Le source de `src/camera.jsx`, avec les images de la démo à la place du vide. Un repère disparu arrête la construction. */
export function brancherCameras(code, composant) {
  if (code.split(REPERE).length !== 2) throw new Error('src/camera.jsx a changé : la démo en ligne ne sait plus où mettre ses images de caméras');
  return `import { CameraDemo } from ${JSON.stringify(composant)};\n` + code.replace(REPERE,
    "if (mode === 'off') return <CameraDemo haid={haid} online={online} dit={nom ? tr('Caméra {x}, en direct', { x: nom }) : tr('Flux de la caméra')} />;");
}

export function greffonCamerasDemo() {
  let racine = '';
  return {
    name: 'loggia-cameras-demo',
    apply: 'build',
    enforce: 'pre',
    configResolved(c) { racine = c.root; },
    transform(code, id) {
      const f = id.split('?')[0].replace(/\\/g, '/');
      if (!f.endsWith('/src/camera.jsx')) return null;
      return { code: brancherCameras(code, join(racine, 'site', '_cameras.jsx').replace(/\\/g, '/')), map: null };
    },
  };
}
