//  What every stage that shows a model on its own shares: the model viewer
//  (model_viewer.js: art pages, the chooser pages, a node's models) and the
//  look preview (look_preview.js). Its renderer, see-through so the page's
//  stage shows behind the model (model_files.ts ViewerStyle, dark or light
//  by the container's data-backdrop); the drawing kept the size of its
//  canvas; the camera put where a model fits the view; and the button that
//  makes the stage dark or light. Each keeps its own lights: the viewer
//  its plain studio, the preview the world's. The world's 3D view draws
//  places, not a model on a stage, and borrows only the stage's colours.
//
//  Nothing here fetches or keeps anything in the browser (the viewer's
//  rules, test/viewer_files.test.ts).

import { Box3, Sphere, Vector3, WebGLRenderer } from '../vendor/three/build/three.module.js';
import { useRenderer } from './model_load.js';

//  sharper screens are drawn at no more than this many pixels to a CSS pixel,
//  which keeps phones with very dense screens from drawing nine times over
export const MaxPixelRatio = 2;

//  The stage's two colours, for 3D views drawn on a colour of their own
//  rather than over the page (the world's 3D view): the middle of the
//  gradients the pages' stages use (model_files.ts ViewerStyle)
export const StageColours = { dark: 0x15121f, light: 0xe8e8ee };

//  where the camera looks from when it first frames a model: in front, a
//  little to the right and above
const FrameFrom = new Vector3(1, 0.6, 1.6).normalize();

//  A renderer for |canvas|, see-through, at no more than MaxPixelRatio, and
//  able to read the hub's lighter copies (KTX2 textures). Throws where the
//  browser can't draw 3D
export function stageRenderer(canvas) {
    const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(Math.min(canvas.ownerDocument.defaultView.devicePixelRatio || 1, MaxPixelRatio));
    useRenderer(renderer);
    return renderer;
}

//  The drawing the size its canvas is shown at, and |camera| its shape;
//  false while the canvas isn't shown (no size)
export function fitStage(renderer, camera) {
    const canvas = renderer.domElement;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (0 === width || 0 === height) {
        return false;
    }
    const ratio = Math.min(canvas.ownerDocument.defaultView.devicePixelRatio || 1, MaxPixelRatio);
    if (renderer.getPixelRatio() !== ratio) {
        renderer.setPixelRatio(ratio);
    }
    if (canvas.width !== Math.floor(width * ratio) || canvas.height !== Math.floor(height * ratio)) {
        renderer.setSize(width, height, false);
    }
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    return true;
}

//  |camera| (and |controls|, orbiting) put where all of |object| fits the
//  view, whatever its size and wherever its maker put it: its middle, how
//  far it reaches from it, and how far off the camera stands
//  (|from|: the way to the camera from the model, as FrameFrom is)
export function frameOn(camera, controls, object, from = FrameFrom) {
    const box = new Box3().setFromObject(object);
    const sphere = new Sphere(new Vector3(), 1);
    if (!box.isEmpty()) {
        box.getBoundingSphere(sphere);
    }
    const radius = sphere.radius > 0 && Number.isFinite(sphere.radius) ? sphere.radius : 1;
    const halfHeight = (camera.fov / 2) * (Math.PI / 180);
    const halfWidth = Math.atan(Math.tan(halfHeight) * (camera.aspect || 1));
    const distance = (radius / Math.sin(Math.min(halfHeight, halfWidth))) * 1.05;
    camera.near = distance / 100;
    camera.far = distance * 100;
    camera.position.copy(sphere.center).addScaledVector(from, distance);
    camera.updateProjectionMatrix();
    controls.target.copy(sphere.center);
    controls.minDistance = radius * 0.2;
    controls.maxDistance = distance * 5;
    controls.update();
    return { centre: sphere.center.clone(), radius, distance };
}

//  The button that makes |container|'s stage light or dark: its
//  data-backdrop, "dark" to start (unless the page set it), kept on the
//  container, so a stage made again in it keeps it, and nowhere else
export function backdropButton(container, text = 'Light background') {
    const doc = container.ownerDocument;
    const button = doc.createElement('button');
    button.type = 'button';
    button.textContent = text;
    if ('light' !== container.dataset.backdrop) {
        container.dataset.backdrop = 'dark';
    }
    const shown = () => button.setAttribute('aria-pressed', 'light' === container.dataset.backdrop ? 'true' : 'false');
    shown();
    button.addEventListener('click', () => {
        container.dataset.backdrop = 'light' === container.dataset.backdrop ? 'dark' : 'light';
        shown();
    });
    return button;
}
