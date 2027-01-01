// Owner-supplied Bing AI Performance Pages export. Only canonical public page
// paths and counts are retained. No query strings, query exports or tokens.
export const key = 'citations/bing-pages-v1';
const fail = () => { throw new Error('Invalid citations report'); };
const date = value => typeof value==='string' && /^\d{4}-\d\d-\d\d$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;
function split(line, delimiter){
    const fields=[];
    let quoted=false,value='';
    for(let i=0;i<line.length;i++){
        const c=line[i];
        if(c==='"'){
            if(quoted && line[i+1]==='"'){value+='"';++i;}
            else quoted=!quoted;
        } else if(!quoted && c===delimiter) {fields.push(value.trim());value='';}
        else value+=c;
    }
    if(quoted)fail();
    fields.push(value.trim());
    return fields;
}
export function parse({start,end,csv}){
    if(!date(start)||!date(end)||start>end||end>new Date().toISOString().slice(0,10)||
        typeof csv!=='string'||csv.length>1500000)fail();
    const lines=csv.replace(/^\uFEFF/,'').split(/\r?\n/).filter(s=>s.trim());
    if(lines.length<2||lines.length>15001)fail();
    const header=lines.shift();
    const sep=header.includes('\t')?'\t':header.includes(';')?';':',';
    const fields=split(header,sep).map(h=>h.toLowerCase().replace(/[\s_-]/g,''));
    const path=fields.findIndex(f=>/^(?:url|page|pages|pageurl|citedpage|citedurl|citedpages|网址|页面|网页|页面网址|引用页面)$/.test(f));
    const count=fields.findIndex(f=>/^(?:totalcitations|citations|citationcount|citationscount|引用次数|总引用次数|引用量|引用数)$/.test(f));
    if(path<0||count<0||fields.some(f=>/query|queries|grounding|查询/.test(f)))fail();
    const seen=new Set(), pages=new Map();
    let total=0;
    for(const line of lines){
        const parts=split(line,sep);
        if(parts.length!==fields.length)fail();
        const url=new URL(parts[path]);
        if(!['https:','http:'].includes(url.protocol)||url.username||url.password||
           !['www.1aminvesting.com','1aminvesting.com'].includes(url.host)||seen.has(url.href))fail();
        seen.add(url.href);
        const slug=url.pathname;
        if(slug.length>220 || !/^\/(?:index\.html|(?:research|r|weekly|deep-dives)\/[a-zA-Z0-9._\/-]*|sitemap\.xml|llms\.txt)?$/.test(slug))fail();
        if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(parts[count]))fail();
        const n=Number(parts[count].replaceAll(',',''));
        total+=n;
        if(!Number.isSafeInteger(total))fail();
        pages.set(slug,(pages.get(slug)||0)+n);
    }
    return {source:'Bing AI Performance',start,end,total,pages:pages.size,
        top:[...pages].sort((a,b)=>b[1]-a[1]).slice(0,20)};
}
