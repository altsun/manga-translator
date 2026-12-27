// Synthetic geometry only. Expected frames are literal independent labels,
// not values copied from computeLayout or the rendered receipt.
const strip=(id,x,y,color,text='TÊN TEN!!')=>({
  id,cls:'text_bubble',shape:'rect',x:x+4,y:y+78,w:88,h:32,
  bubble:{x,y,w:91,h:188},text,style:{color}
});
const tall=(id,x,y,color)=>({
  id,cls:'text_bubble',shape:'rect',x:x+5,y:y+39,w:78,h:110,
  bubble:{x,y,w:84,h:180},text:'CẬU ĐI VỚI TÔI MỘT LÁT ĐƯỢC KHÔNG?',style:{color}
});
const readable=(id,x,y,color)=>({
  id,cls:'text_bubble',shape:'rect',x:x+10,y:y+10,w:190,h:130,
  bubble:{x,y,w:210,h:150},text:'Chào cậu.',style:{color}
});
const expect=(id,frame,expanded,ink=true)=>({id,frame,expanded,ink});
const red='#e00000',blue='#0000e0',green='#00c000';
export const pages=[
  {name:'portrait-disjoint',width:360,height:620,regions:[
    strip('a',20,20,red),tall('b',180,210,blue),readable('c',12,410,green)
  ],expected:[
    expect('a',[27,35,77,158],true),expect('b',[187,224,70,152],true),expect('c',[22,420,190,130],false)
  ]},
  {name:'landscape-mixed-shared',width:640,height:360,regions:[
    strip('a',20,20,red),{...strip('b',20,20,blue,'TÊN TIN!!'),y:138},strip('c',360,20,green,'CHÀO CẬU!')
  ],expected:[
    expect('a',[24,98,88,32],false),expect('b',[24,138,88,32],false),expect('c',[367,35,77,158],true)
  ]},
  {name:'portrait-page-local-blocker',width:320,height:460,regions:[
    strip('a',20,20,red),tall('b',180,230,blue),
    {id:'c',cls:'text_bubble',shape:'rect',x:194,y:248,w:20,h:15,text:'',style:{color:green,keep:true}}
  ],expected:[
    expect('a',[27,35,77,158],true),expect('b',[185,269,78,110],false),expect('c',null,false,false)
  ]},
  {name:'small-page-edge-and-manual',width:320,height:360,regions:[
    strip('a',4,4,red),{...strip('b',186,4,blue,'CHÀO CẬU!'),style:{color:blue,align:'left'}}
  ],expected:[
    expect('a',[11,19,77,158],true),expect('b',[190,82,88,32],false)
  ]},
  {name:'fixed-size-peer-reserves-page',width:480,height:360,regions:[
    strip('a',20,20,red),{id:'b',cls:'text_bubble',shape:'rect',x:300,y:60,w:100,h:50,
      text:'OK',style:{color:blue,autoFit:false}}
  ],expected:[
    expect('a',[24,98,88,32],false),expect('b',[300,60,100,50],false)
  ]}
];
export const sequence=[
  {page:0,label:'portrait-first',reverse:false},{page:1,label:'mixed-first',reverse:false},
  {page:2,label:'local-blocker',reverse:false},{page:3,label:'edge-manual',reverse:false},
  {page:4,label:'fixed-peer',reverse:false},{page:1,label:'mixed-reversed',reverse:true},
  {page:0,label:'portrait-revisited',reverse:false}
];

// Oracle labels remain independent of mutable observed/test receipts.
function freeze(value){if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}}
freeze(pages);freeze(sequence);
