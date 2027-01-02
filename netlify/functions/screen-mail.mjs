import { getStore } from '@netlify/blobs';
import { serve } from '../lib/screen-mail.mjs';
export default request => serve(request,process.env,getStore({name:'screener-subscriptions',consistency:'strong'}));
