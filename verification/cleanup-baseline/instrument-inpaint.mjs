export function instrumentInpaint(source){
 const replace=(from,to)=>{const first=source.indexOf(from);if(first<0||source.indexOf(from,first+from.length)>=0)throw new Error('The benchmark-only flat compositor seam changed');source=source.slice(0,first)+to+source.slice(first+from.length);};
 replace('async function inpaintImage(image, regions, { onProgress, contextPad = CONTEXT_PAD } = {})','async function inpaintImage(image, regions, { onProgress, contextPad = CONTEXT_PAD, flatShape } = {})');
 replace('octx.fillStyle = `rgb(${paper.join(", ")})`;\n        pathShape(octx, shape);','octx.fillStyle = `rgb(${paper.join(", ")})`;\n        pathShape(octx, flatShape ? flatShape(shape, paper) : shape);');
 return source;
}
