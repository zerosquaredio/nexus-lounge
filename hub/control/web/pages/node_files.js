//  Choosing files on "Your node" (node_page.ts): all of those shown at once.
//  The page works without it.

const all = document.getElementById('node-all');
const each = [...document.querySelectorAll('.node-files input[name=item]')];

function shown() {
    const n = each.filter(b => b.checked).length;
    all.checked = n === each.length;
    all.indeterminate = n > 0 && n < each.length;
}
if (all && each.length) {
    all.closest('label').hidden = false;
    all.addEventListener('change', () => each.forEach(b => (b.checked = all.checked)));
    each.forEach(b => b.addEventListener('change', shown));
    //  (a browser may keep the boxes as they were on the way back)
    shown();
}
