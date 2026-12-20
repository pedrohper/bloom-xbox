const QR=require(process.env.BLOOM_QR || "qrcode-terminal/vendor/QRCode");
function qrSvg(link){
 const q=new QR(-1,0);q.addData(link);q.make();
 const size=q.modules.length+8;
 const cells=q.modules.map((row,y)=>row.map((on,x)=>on?"M"+(x+4)+" "+(y+4)+"h1v1h-1z":"").join("")).join("");
 const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+(size*8)+'" height="'+(size*8)+'" viewBox="0 0 '+size+' '+size+'" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="'+cells+'"/></svg>';
 return svg;
}
module.exports=qrSvg;
