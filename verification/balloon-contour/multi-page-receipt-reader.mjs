// Bounded synthetic loopback receipt: bytes first, strict UTF-8 once.
export async function readReceipt(chunks,maxBytes=131072) {
  const buffers=[];let size=0;
  for await(const chunk of chunks){
    size+=chunk.length;
    if(size>maxBytes)return {status:413};
    buffers.push(chunk);
  }
  try{
    const receipt=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(Buffer.concat(buffers,size)));
    return {status:204,receipt};
  }catch{return {status:404};}
}
