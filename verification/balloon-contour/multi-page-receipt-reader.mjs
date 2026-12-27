// Bounded synthetic loopback receipt: bytes first, strict UTF-8 once.
export async function readReceipt(chunks) {
  const buffers=[];let size=0;
  for await(const chunk of chunks){
    size+=chunk.length;
    if(size>131072)return {status:413};
    buffers.push(chunk);
  }
  try{
    const receipt=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(Buffer.concat(buffers,size)));
    return {status:204,receipt};
  }catch{return {status:404};}
}
