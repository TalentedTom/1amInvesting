import { getStore } from '@netlify/blobs';
import { serve } from '../lib/owner-traffic.mjs';

export default request => serve(request,process.env,getStore);
