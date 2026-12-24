//  The Controls page (build_places_physics.md, decision 13): a person's keys
//  and controllers for moving in the world, set by doing: press the key,
//  move the axis or press the button. Its script fills the tables in and
//  saves the whole set to the hub, which checks it (controls.ts).

import { pageScript } from './page_script.ts';

export const ControlsPath = '/me/controls';
export const ControlsScriptPath = '/me/controls.js';

export function controlsBody(notice = ''): string {
    return `${notice}
<p>How you move in the world on the map: with the keyboard while the map has focus, and with a game controller
(Xbox, PlayStation and others) or a flight stick and throttle, several at once. They're kept on your profile
here, so they follow you to another device.</p>
<noscript><p class="warn">Assigning keys and buttons needs this page's script.</p></noscript>
<h2>Keys</h2>
<table id="keys"><tr><th>Action</th><th>Keys</th><th></th></tr></table>
<h2>Controllers and joysticks</h2>
<p class="hint">A controller the browser knows the layout of (most Xbox and PlayStation ones) works as it
comes. Others (flight sticks, throttles) start from the preset below; assign each action by doing: press
"Assign", then move the axis or press the button you want. Press a controller's button first so the browser
shows it.</p>
<p><label for="preset">Unknown controllers start from</label>
<select id="preset"><option value="controller">a game controller</option><option value="flight">a flight stick and throttle</option></select>
<label for="dead">Dead zone</label> <input id="dead" type="number" min="0" max="0.9" step="0.05"></p>
<div id="pads"><p class="dim">No controller seen yet.</p></div>
<form method="post" action="${ControlsPath}" id="save">
<input type="hidden" name="controls" id="controls">
<p><button>Save</button> <span id="said" class="dim" role="status"></span></p>
</form>
<form method="post" action="${ControlsPath}"><input type="hidden" name="reset" value="yes">
<p><button>Reset to defaults</button></p></form>
<p><a href="/space">Back to the space</a></p>
<script src="${ControlsScriptPath}" defer></script>`;
}

export const ControlsScript = pageScript(['controls.js']);
