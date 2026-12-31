//  The scripts a model's page runs (build_3d_slice.md §5): the hub's own
//  viewer in web/ and its copy of three.js in vendor/three/, served from the
//  hub's own address and nowhere else, by a fixed list: a request names one
//  of these or gets nothing. Each is read once, when first asked for, and
//  carries a tag of its contents, so a browser that has it asks again only
//  to hear it hasn't changed.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const control = join(dirname(fileURLToPath(import.meta.url)), '..');

//  A stage's colours (web/model_stage.js), wherever a model is shown on
//  one: dark (lights show best) or light, as its Light background button
//  sets the data-backdrop of what holds its canvas
export const StageStyle = `[data-backdrop="dark"] canvas { background: var(--stage-backdrop, radial-gradient(circle, #1d1830, #07060c)); }
[data-backdrop="light"] canvas { background: radial-gradient(circle, #ffffff, #dcdce4); }`;

//  How a page styles the viewer (web/model_viewer.js), the same on each
//  page that shows one: its canvas, its row of buttons, and its stage
export const ViewerStyle = `#model-viewer canvas { display: block; width: 100%; aspect-ratio: 4 / 3; border: 1px solid var(--line); touch-action: none; }
${StageStyle}
.model-viewer-buttons { display: flex; flex-wrap: wrap; gap: .4rem; margin: .4rem 0; }
.model-viewer-buttons button { margin: 0; }
.model-viewer-buttons [aria-pressed="true"] { font-weight: bold; }`;

//  the hub's own, in web/
export const ViewerScripts = ['model_page.js', 'model_viewer.js', 'model_file.js', 'model_load.js', 'space_3d.js', 'space_common.js', 'space_labels.js', 'space_lines.js', 'space_wear.js', 'space_room.js', 'space_gateways.js', 'space_people.js', 'space_decks.js', 'space_chess_play.js', 'space_build.js', 'space_grab.js', 'space_rides.js', 'space_fly.js', 'space_vr.js', 'space_wheel.js', 'space_slate.js', 'space_tool.js', 'bone_pick.js', 'space_panel.js', 'space_bench.js', 'space_fx.js', 'space_wires.js', 'space_screens.js', 'space_chess.js', 'chess_moves.js', 'floor_way.js', 'wire_plan.js', 'model_stage.js', 'look_preview.js', 'chooser.js', 'look_options.js', 'mouth_shapes.js', 'model_wake.js', 'view_api.js', 'space_globe.js', 'room_shape.js', 'sat_facts.js', 'sky_math.js', 'partition.js', 'stands.js', 'way_round.js', 'space_gates.js', 'detail_guess.js', 'own_walk.js', 'ground.js', 'space_ground.js', 'space_casts.js', 'space_cables.js', 'space_taken.js', 'space_light.js', 'figure_pose.js', 'look_colours.js', 'model_parts.js', 'model_materials.js', 'space_parts.js', 'space_paint.js', 'space_textures.js'];
//  The map page's own scripts that host others' views (H42 step 2): not held
//  to the model viewer's rules (they make a frame, fetch the hub's files for
//  a view, keep its settings), but to their own (view_api.test.ts)
//  and those that play an arcade's games and carry their pictures
export const HostScripts = ['view_frame.js', 'arcade_play.js', 'arcade_watch.js', 'screens_room.js'];

//  the copy of three.js, by the paths the viewer and its files import
export const VendoredScripts = [
    'build/three.module.js',
    'build/three.core.js',
    'examples/jsm/loaders/GLTFLoader.js',
    'examples/jsm/controls/OrbitControls.js',
    'examples/jsm/utils/BufferGeometryUtils.js',
    'examples/jsm/utils/SkeletonUtils.js',
    'examples/jsm/environments/RoomEnvironment.js',
    //  KTX2 textures, in the hub's own lighter copies of models
    //  (build_asset_levels decision 10): the loader, what it imports, and
    //  Basis Universal's transcoder, which it runs in a worker
    'examples/jsm/loaders/KTX2Loader.js',
    'examples/jsm/utils/WorkerPool.js',
    'examples/jsm/libs/ktx-parse.module.js',
    'examples/jsm/libs/zstddec.module.js',
    'examples/jsm/math/ColorSpaces.js',
    'examples/jsm/libs/basis/basis_transcoder.js',
    'examples/jsm/libs/basis/basis_transcoder.wasm',
    //  avatars (H43): pixiv's three-vrm, which reads VRM looks
    'examples/jsm/libs/three-vrm.module.min.js',
    //  and its companion, which plays VRM Animation clips (the shared
    //  clips, below) on any VRM avatar
    'examples/jsm/libs/three-vrm-animation.module.min.js',
    //  the 3D view's effects at High detail (space_fx.js): selective glow
    //  and soft shadows in corners (ambient occlusion), and what they import
    'examples/jsm/postprocessing/EffectComposer.js',
    'examples/jsm/postprocessing/Pass.js',
    'examples/jsm/postprocessing/MaskPass.js',
    'examples/jsm/postprocessing/RenderPass.js',
    'examples/jsm/postprocessing/ShaderPass.js',
    'examples/jsm/postprocessing/OutputPass.js',
    'examples/jsm/postprocessing/UnrealBloomPass.js',
    'examples/jsm/postprocessing/GTAOPass.js',
    'examples/jsm/shaders/CopyShader.js',
    'examples/jsm/shaders/OutputShader.js',
    'examples/jsm/shaders/LuminosityHighPassShader.js',
    'examples/jsm/shaders/GTAOShader.js',
    'examples/jsm/shaders/PoissonDenoiseShader.js',
    'examples/jsm/math/SimplexNoise.js',
    //  reads the sky picture (below), an HDR file
    'examples/jsm/loaders/HDRLoader.js',
];

//  satellite.js's SGP4 (H50 step 2; vendor/satellite/README.md): the part
//  the 3D view uses to work out where each satellite is, as copied
export const SatelliteScripts = [
    'constants.js',
    'ext.js',
    'io.js',
    'propagation.js',
    'transforms.js',
    'propagation/check-for-decay.js',
    'propagation/dpper.js',
    'propagation/dscom.js',
    'propagation/dsinit.js',
    'propagation/dspace.js',
    'propagation/gstime.js',
    'propagation/initl.js',
    'propagation/propagate.js',
    'propagation/SatRec.js',
    'propagation/sgp4.js',
    'propagation/sgp4init.js',
];

//  Voice in places (build_voice.md §2a), for the map's page alone: its
//  script, held to rules of its own (test/voice_files.test.ts) as it
//  talks to the voice server and plays sound, and LiveKit's client, which
//  it imports, as copied (vendor/livekit/README.md)
export const VoiceScripts = [
    'voice/space_voice.js',
    'vendor/livekit/livekit-client.esm.mjs',
    //  writing down what one says (build_voice.md §2b): the page's part, the
    //  mic's sound taken at 16 kHz, and the worker running Whisper; the
    //  engine and the models are installed by the admin (voice_words.ts)
    'voice/space_words.js',
    'voice/words_capture.js',
    'voice/words_worker.js',
    'voice/mic_words.js',
    //  the mic and speakers chosen, and /me's test of them (§2d)
    'voice/voice_devices.js',
    'voice/mic_test.js',
    //  typed lines spoken (§2e): the page's part, the worker running
    //  Kokoro, and kokoro-js's text normaliser (vendor/kokoro-js/)
    'voice/speak_lines.js',
    'voice/speak_worker.js',
    'voice/kokoro_text.js',
    //  mouths moving (step 6): shapes from a typed line's sounds, and from
    //  a live voice's loudness
    'voice/mouths.js',
];
//  the workers, served with a policy of their own
export const VoiceWorkers = ['/voice/words_worker.js', '/voice/speak_worker.js'];

//  The sky picture that lights outdoor places at Standard and Full detail
//  (build_looks_content.md §16): Poly Haven's "Kloofendal 48d Partly Cloudy
//  (Pure Sky)" by Greg Zaal, CC0, at 1k; in looks/sky/, served at
//  /web/sky/sky.hdr
export const SkyPath = '/web/sky/sky.hdr';

//  A globe's pictures and the stars (H50), in looks/globe/, served at
//  /web/globe/<name>: NASA's Blue Marble (day, 2002) and the Earth at
//  night (Suomi NPP, 2012), both public domain, at 2k (Low) and 4k; and
//  the Yale Bright Star Catalogue's stars to magnitude 6 (public domain);
//  and what lies under each half degree, from Natural Earth (public
//  domain), for where a satellite is over
export const GlobeFiles = ['earth-day-2k.jpg', 'earth-day-4k.jpg', 'earth-night-2k.jpg', 'earth-night-4k.jpg', 'stars.json', 'places.json'];

//  A file a thing is made of, as its own part (the owner's, 2026-12-22: a
//  globe's place names go with it when it's copied): where the hub serves
//  it, its SHA-256 and size, and whose it is
export interface Part {
    path: string;
    sha256: string;
    bytes: number;
    credit: string;
}

//  Each globe's parts (H50): its day and night pictures and what lies
//  under each place, with their credits (the stars are the sky's, not a
//  globe's). Read once, when first asked for
const GlobePartsOf: Record<string, [string, string][]> = {
    earth: [
        ['earth-day-2k.jpg', "NASA's Blue Marble (2002), public domain"],
        ['earth-day-4k.jpg', "NASA's Blue Marble (2002), public domain"],
        ['earth-night-2k.jpg', "NASA's Earth at night (Suomi NPP, 2012), public domain"],
        ['earth-night-4k.jpg', "NASA's Earth at night (Suomi NPP, 2012), public domain"],
        ['places.json', "Natural Earth's countries and seas, public domain"],
    ],
};
const partsRead = new Map<string, Part[]>();
export function globeParts(globe: string): Part[] {
    let parts = partsRead.get(globe);
    if (!parts) {
        parts = (GlobePartsOf[globe] ?? []).flatMap(([name, credit]) => {
            try {
                const body = readFileSync(join(control, 'looks', 'globe', name));
                return [{ path: `/web/globe/${name}`, sha256: createHash('sha256').update(body).digest('hex'), bytes: body.length, credit }];
            } catch {
                return [];
            }
        });
        partsRead.set(globe, parts);
    }
    return parts;
}

//  The hub's shared clips (H43 step e): what any VRM avatar without clips
//  of its own does as it stands, walks, runs and sits. VRM Animation files
//  in looks/clips/, made by looks/tools/make_vrma.ts from Quaternius's
//  Universal Animation Library (CC0); served at /web/clips/<name>.vrma
//  (2026-12-21: jumping, talking, a wave and a dance as well)
export const SharedClips = ['idle', 'walk', 'run', 'sit_down', 'sit', 'stand_up', 'jump_start', 'jump', 'jump_land', 'talk', 'sit_talk', 'wave', 'dance'];

const Files = new Map<string, string>([
    ...[...ViewerScripts, ...HostScripts].map(name => [`/web/${name}`, join(control, 'web', name)] as [string, string]),
    ...VendoredScripts.map(
        path => [`/vendor/three/${path}`, join(control, 'vendor', 'three', ...path.split('/'))] as [string, string]
    ),
    ...SatelliteScripts.map(
        path => [`/vendor/satellite/${path}`, join(control, 'vendor', 'satellite', ...path.split('/'))] as [string, string]
    ),
    ...SharedClips.map(name => [`/web/clips/${name}.vrma`, join(control, 'looks', 'clips', `${name}.vrma`)] as [string, string]),
    [SkyPath, join(control, 'looks', 'sky', 'sky.hdr')],
    ...GlobeFiles.map(name => [`/web/globe/${name}`, join(control, 'looks', 'globe', name)] as [string, string]),
    ...VoiceScripts.map(path => [`/${path}`, join(control, ...path.split('/'))] as [string, string]),
]);

export interface ViewerFile {
    body: Buffer;
    etag: string;
    type: string;
}

const read = new Map<string, ViewerFile>();

//  The file served at |path|, if it is one of the viewer's
export function viewerFile(path: string): ViewerFile | null {
    const on = Files.get(path);
    if (!on) {
        return null;
    }
    let file = read.get(path);
    if (!file) {
        const body = readFileSync(on);
        file = {
            body,
            etag: `"${createHash('sha256').update(body).digest('hex').slice(0, 32)}"`,
            type: path.endsWith('.wasm') ? 'application/wasm' : path.endsWith('.vrma') ? 'model/gltf-binary' : path.endsWith('.hdr') ? 'image/vnd.radiance' : path.endsWith('.jpg') ? 'image/jpeg' : path.endsWith('.json') ? 'application/json' : 'text/javascript; charset=utf-8',
        };
        read.set(path, file);
    }
    return file;
}

//  Every script above, as one name for just these: another when any of them
//  changes (the map's page asks whether it's still the one it was given)
export function scriptsVersion(): string {
    const hash = createHash('sha256');
    for (const [path, on] of Files) {
        if (/\.m?js$/.test(path)) {
            hash.update(path).update('\0').update(readFileSync(on));
        }
    }
    return hash.digest('hex');
}

//  What a page drawing models allows besides its scripts from the hub's
//  address: KTX2 textures (the hub's own lighter copies, decision 10) are
//  turned into the graphics card's formats by Basis Universal's
//  transcoder, WebAssembly the loader runs in workers it makes from blob:
//  addresses. Compiling WebAssembly isn't running script from elsewhere:
//  the transcoder's own files still come from the hub alone
export const DrawingModels = "'wasm-unsafe-eval'";
export const DrawingWorkers = 'worker-src blob:';

//  The model page's policy: the hub's pages' own, and besides, its scripts
//  from the hub's address, the one fetch of the model, the pictures the
//  viewer makes in the page from the model's textures, and the transcoder
//  (above). Nothing from any other address.
export function modelPagePolicy(publicUrl: string): string {
    return `default-src 'none'; script-src 'self' ${DrawingModels}; ${DrawingWorkers}; connect-src 'self'; style-src 'unsafe-inline'; img-src 'self' blob: ${publicUrl}; font-src 'self'; form-action 'self' https:; frame-ancestors 'none'; base-uri 'none'`;
}
