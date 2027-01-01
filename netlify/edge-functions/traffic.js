import { getStore } from '@netlify/blobs';
import catalog from '../../research/catalog.json' with {type:'json'};
import { classifyWith, record, storage } from '../lib/traffic.mjs';

const classify = classifyWith(catalog);
export default function traffic(request, context) {
    const event = classify(request);
    if (event) {
        context.waitUntil(record(getStore(storage),event).catch(()=>{
            console.warn('Traffic count could not be saved');
        }));
    }
    // Pass through to the normal site, including cached static resources.
}
export const config = {
    path:['/','/index.html','/r/*','/research/*','/weekly/*','/deep-dives/*','/llms.txt','/sitemap.xml','/comparison-sitemap.xml'],
    onError:'bypass'
};
