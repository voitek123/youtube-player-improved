// inject.js - document_start injector: puts the page-context prevention helper
// in place before YouTube's first render / first data assignment.
(function () {
"use strict";
if (window.__yccInjectDone) return;
window.__yccInjectDone = true;
const s = document.createElement("script");
s.src = browser.runtime.getURL("pagetranslation.js");
(document.head || document.documentElement).appendChild(s);
s.onload = () => { try { s.remove(); } catch (e) {} };
})();