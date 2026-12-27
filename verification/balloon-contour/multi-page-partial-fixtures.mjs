// Follow-up to the immutable #81 fixture labels. Preserve the historical
// pages/sequence and receipt; only the newly supported partial frame changes.
import {pages as prior,sequence} from './multi-page-fixtures.mjs';
export {sequence};
export const pages=structuredClone(prior);
// Full inset [187,244,70,152]; the kept rectangle ends at y=263.
// The remaining 70*133=9310px² exceeds the source 78*110=8580px² and
// contains the source center. A side trim has smaller-than-source area.
const target=pages[2].expected.find(row=>row.id==='b');
target.frame=[187,263,70,133];
target.expanded=true;
function freeze(value){if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}}
freeze(pages);
