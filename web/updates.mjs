export const deviceKey=device=>device.kind+':'+device.id;
export function freshUpdateJob(job,receivedAt,now=Date.now()){
  return Number.isFinite(receivedAt)&&Number.isFinite(now)&&now>=receivedAt&&now-receivedAt<10000&&['caching','preparing','uploading','verifying','restarting'].includes(job?.state);
}
export function activeUpdateDevices(job,receivedAt,now=Date.now()){
  if(!freshUpdateJob(job,receivedAt,now))return [];
  if(job.state==='caching')return Number.isInteger(job.hostPlayer)&&job.hostPlayer>=1&&job.hostPlayer<=9?[{kind:'gun',id:job.hostPlayer,state:'caching',...(Number.isFinite(job.cache?.progress)?{progress:Math.max(0,Math.min(100,Math.round(job.cache.progress)))}:{})}]:[];
  if(!Array.isArray(job.devices))return [];
  return (job.devices??[]).filter(d=>['preparing','uploading','verifying','restarting'].includes(d.state)&&['gun','target'].includes(d.kind)&&Number.isInteger(d.id)&&d.id>=1&&d.id<=(d.kind==='gun'?9:254));
}
export function updateMonitoringPaused(job,receivedAt,errorCode,now=Date.now()){
  if(!freshUpdateJob(job,receivedAt,now)||!Number.isInteger(job.hostPlayer)||job.hostPlayer<1||job.hostPlayer>9)return false;
  return job.state==='caching'||job.state==='preparing'||activeUpdateDevices(job,receivedAt,now).some(d=>['uploading','verifying','restarting'].includes(d.state)&&(d.kind==='gun'&&d.id===job.hostPlayer?errorCode==='MAIN_UPDATING':errorCode==='RECEIVER_UPDATING'));
}
export function updateStatus(device,job){
  const labels={queued:'Queued',preparing:'Preparing',uploading:'Uploading',verifying:'Verifying',restarting:'Reconnecting',complete:'Updated',skipped:'Already current',failed:'Failed',simulated:'Demo preview'};
  const active=['preparing','uploading','verifying','restarting'].includes(device.state);
  const percent=device.state==='uploading'&&job.upload?.state==='uploading'?' · '+Math.max(0,Math.min(100,Math.round(job.upload.progress)))+'%':'';
  return {label:(labels[device.state]??device.state)+percent,icon:active?'spinner':['complete','skipped'].includes(device.state)?'success':device.state==='failed'?'error':'queued',error:device.error??''};
}
export function canUpdate(device){
  return ['gun','target'].includes(device.kind)&&Number.isInteger(device.id)&&device.id>=1&&device.id<=(device.kind==='gun'?9:254)&&device.online&&device.protocol===5&&device.statusFresh!==false&&device.updateReady===true&&device.sharedUpdateReady===true&&device.controlReady!==false;
}
export function planUpdates(devices,keys,host,{mainFirst=false}={}){
  if(devices.some(d=>d.kind==='gun'&&d.online&&d.playing))throw new Error('Stop the match before preparing updates');
  const selected=new Set(keys);
  if(!selected.size)throw new Error('Select at least one device');
  const plan=[];
  for(const key of selected){const d=devices.find(d=>deviceKey(d)===key);if(!d||!canUpdate(d))throw new Error('A selected device is offline or needs the shared-OTA firmware first');plan.push({kind:d.kind,id:d.id});}
  // Only the one-time policy bootstrap needs Main first. Compatible fleets
  // keep their existing relay alive until every selected receiver is done.
  return plan.sort((a,b)=>((a.kind==='gun'&&a.id===host?1:0)-(b.kind==='gun'&&b.id===host?1:0))*(mainFirst?-1:1)||Number(a.kind==='gun')-Number(b.kind==='gun')||a.id-b.id);
}
