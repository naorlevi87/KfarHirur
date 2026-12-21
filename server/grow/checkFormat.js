import { Buffer } from 'node:buffer';

// Private inbox parser. Nothing parsed here can enter the live payment writer.
const allowedBytes=16384;
const isObject=v=>v!==null && typeof v==='object' && !Array.isArray(v);
const types=['application/json','application/x-www-form-urlencoded','multipart/form-data','text/plain'];
const objectFields=['paymentSum','sum','transactionCode','webhookKey','paymentDate'];

async function decode(req,format) {
  if (req.headers['content-encoding'] || Number(req.headers['content-length'])>allowedBytes) return null;
  const chunks=[];
  let bytes=0;
  for await (const chunk of req.iterator({destroyOnReturn:false})) {
    if ((bytes+=chunk.length)>allowedBytes) return null;
    chunks.push(chunk);
  }
  const raw=Buffer.concat(chunks);
  if (format===2 || format===3) {
    const parts=await new Response(raw,{headers:{'content-type':req.headers['content-type']}}).formData();
    const values=Object.create(null);
    for (const [key,value] of parts) {
      if (typeof value!=='string' || Object.hasOwn(values,key)) return null;
      values[key]=value;
    }
    return values;
  }
  const text=new TextDecoder('utf-8',{fatal:true}).decode(raw);
  const payload=JSON.parse(text);
  if (!isObject(payload)) return null;
  const outside=text.replace(/"(?:[^"\\]|\\.)*"/g,'');
  let members=0;
  JSON.parse(text,(_,value)=>{
    if (isObject(value)) members+=Object.keys(value).length;
    return value;
  });
  return outside.split(':').length===members+1 ? payload : null;
}

export async function checkFormat(req,today,validSubscription,secretFormat,fields,methods) {
  const mime=req.headers['content-type']?.split(';')[0].trim().toLowerCase();
  const format=types.indexOf(mime)+1;
  let root;
  try { root=await decode(req,format); } catch { root=null; }
  const data=Object.create(null);
  let layout=root ? 1 : 0;
  if (root) {
    Object.assign(data,root);
    const nested=['data','payload','transaction'].find(k=>isObject(root[k]) &&
      objectFields.some(f=>Object.hasOwn(root[k],f)));
    if (nested) {
      layout=2;
      for (const [k,v] of Object.entries(root[nested])) {
        if (Object.hasOwn(data,k)) layout=3;
        else data[k]=v;
      }
    }
  }
  const amount=data.paymentSum ?? data.sum;
  const one=amount===1 || (typeof amount==='string' && /^0*1(?:\.0+)?$/.test(amount.trim()));
  const day=typeof data.paymentDate==='string' ? data.paymentDate.trim() : '';
  const match=/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})(?:[ T]\d\d:\d\d(?::\d\d)?)?$/.exec(day);
  const date=match ? [match[3].padStart(4,'20'),match[2].padStart(2,'0'),match[1].padStart(2,'0')].join('-')
    : /^\d{4}-\d\d-\d\d(?:$|T)/.test(day) ? day.slice(0,10) : '';
  const code=data.transactionCode;
  const codeKind=typeof code==='string' && /^[A-Za-z0-9_-]{1,80}$/.test(code) ? 1 :
    Number.isSafeInteger(code) && code>0 ? 2 : code==null ? 0 : 3;
  const currencies=['currency','currencyCode'].filter(k=>Object.hasOwn(data,k));
  const ils=currencies.every(k=>['ILS','376',376].includes(data[k]));
  const exact=(v,expected)=>v==null ? 0 : v===expected ? 1 : 2;
  const extra=Object.keys(data).some(k=>!fields.has(k));
  const method=data.transactionType==null ? 0 : methods.has(data.transactionType) ? 1 : 2;
  // Fixed flags only. No wire values reflected, including unexpected key names.
  const profile=[format,layout, data.paymentSum!=null ? 1 : data.sum!=null ? 2 : 0,
    amount==null ? 0 : typeof amount==='string' ? 1 : typeof amount==='number' ? 2 : 3,
    +one, !day ? 0 : match ? (match[3].length===2 ? 1 : 2) : date ? 3 : 4, +(date===today),
    codeKind, !data.webhookKey ? 0 : validSubscription(data.webhookKey) ? 1 : 2,
    !data.identifyParam ? 0 : secretFormat(data.identifyParam) ? 1 : 2,
    exact(data.paymentDesc,'גיוס המונים'),exact(data.paymentSource,'Payment Links'),
    exact(data.paymentType,'רגיל'),!currencies.length ? 0 : ils ? 1 : 2,method,+extra].join('');
  const candidate=one && date===today && ils && layout!==3 && [1,2].includes(codeKind)
    && validSubscription(data.webhookKey) && data.paymentDesc==='גיוס המונים'
    && !(data.sum!=null && data.paymentSum!=null);
  const decimal=/^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(String(amount).trim());
  const minor=decimal ? Number(decimal[1])*100+Number((decimal[2]||'').padEnd(2,'0')) : 0;
  const delivery=layout!==3 && ils && [1,2].includes(codeKind) && minor>0 &&
    !(data.sum!=null && data.paymentSum!=null) &&
    typeof data.paymentDesc==='string' && data.paymentDesc.trim()==='גיוס המונים'
    ? {data,minor,date} : null;
  return {profile,delivery, data:candidate ? data : null, extra,
    flat:format===1 && layout===1 && codeKind===1 && /^\d\d\/\d\d\/\d\d$/.test(day)
      && typeof amount==='string' && ['1','1.0','1.00'].includes(data.paymentSum)
      && data.paymentType==='רגיל' && data.paymentSource==='Payment Links' && method!==2
      && !Object.values(data).some(v=>v!==null && typeof v==='object')};
}
