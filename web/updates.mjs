export const deviceKey=device=>device.kind+':'+device.id;
export function freshUpdateJob(job,receivedAt,now=Date.now()){
  return Number.isFinite(receivedAt)&&Number.isFinite(now)&&now>=receivedAt&&now-receivedAt<10000&&['caching','preparing','waiting','uploading','verifying','restarting','stopping-test','power-on','power-off'].includes(job?.state);
}
export function activeUpdateDevices(job,receivedAt,now=Date.now()){
  if(!freshUpdateJob(job,receivedAt,now))return [];
  if(job.state==='caching')return Number.isInteger(job.hostPlayer)&&job.hostPlayer>=1&&job.hostPlayer<=15?[{kind:'gun',id:job.hostPlayer,state:'caching',...(Number.isFinite(job.cache?.progress)?{progress:Math.max(0,Math.min(100,Math.round(job.cache.progress)))}:{})}]:[];
  if(!Array.isArray(job.devices))return [];
  return (job.devices??[]).filter(d=>['preparing','waiting','uploading','verifying','restarting'].includes(d.state)&&['gun','target'].includes(d.kind)&&Number.isInteger(d.id)&&d.id>=1&&d.id<=(d.kind==='gun'?15:254));
}
export function updateMonitoringPaused(job,receivedAt,errorCode,now=Date.now()){
  if(!freshUpdateJob(job,receivedAt,now)||!Number.isInteger(job.hostPlayer)||job.hostPlayer<1||job.hostPlayer>15)return false;
  return errorCode==='UPDATE_PREPARING'||job.state==='caching'||job.state==='preparing'||job.state==='waiting'||activeUpdateDevices(job,receivedAt,now).some(d=>['uploading','verifying','restarting'].includes(d.state)&&(d.kind==='gun'&&d.id===job.hostPlayer?errorCode==='MAIN_UPDATING':['RECEIVER_UPDATING','UPDATE_PREPARING'].includes(errorCode)));
}
export function updateStatus(device,job){
  const labels={queued:'Queued',preparing:'Preparing',waiting:'Waiting for receiver',uploading:'Uploading',verifying:'Verifying',restarting:'Reconnecting',complete:'Updated',skipped:'Already current',failed:'Not confirmed',cancelled:'Not started',simulated:'Demo preview'};
  const active=['preparing','waiting','uploading','verifying','restarting'].includes(device.state);
  const percent=device.state==='uploading'&&job.upload?.state==='uploading'?' · '+Math.max(0,Math.min(100,Math.round(job.upload.progress)))+'%':'';
  return {label:(labels[device.state]??device.state)+percent,icon:active?'spinner':['complete','skipped'].includes(device.state)?'success':device.state==='failed'?'error':'queued',error:device.error??''};
}
export function canUpdate(device){
  return ['gun','target'].includes(device.kind)&&Number.isInteger(device.id)&&device.id>=1&&device.id<=(device.kind==='gun'?15:254)&&device.online&&device.protocol===5&&device.statusFresh!==false&&device.updateReady===true&&device.sharedUpdateReady===true;
}
export function updateAvailability(device){
  if(device.seen===false)return 'Not seen';
  if(!device.online)return 'Offline';
  if(device.statusFresh===false)return 'Awaiting status report';
  if(!Number.isInteger(device.firmwareCode)||device.firmwareCode<100)return 'Awaiting firmware report';
  if(device.firmwareCode<400)return 'USB installation required';
  if(device.updateReady!==true)return 'Awaiting update capability';
  if(device.sharedUpdateReady!==true)return 'Awaiting relay capability';
  return device.controlReady===false?'Will re-sync Main':'Ready';
}
export function planUpdates(devices,keys,host,{mainFirst=false,allowSynchronization=false,allowLocalMain=false}={}){
  if(devices.some(d=>d.kind==='gun'&&d.online&&d.playing))throw new Error('Stop the match before preparing updates');
  const selected=new Set(keys);
  if(!selected.size)throw new Error('Select at least one device');
  const plan=[];
  for(const key of selected){const d=devices.find(d=>deviceKey(d)===key);if(!d||!canUpdate(d)||!allowSynchronization&&d.controlReady===false&&!(allowLocalMain&&d.kind==='gun'&&d.id===host))throw new Error('A selected device is offline or needs update synchronization first');plan.push({kind:d.kind,id:d.id});}
  // Only the one-time policy bootstrap needs Main first. Compatible fleets
  // keep their existing relay alive until every selected receiver is done.
  return plan.sort((a,b)=>((a.kind==='gun'&&a.id===host?1:0)-(b.kind==='gun'&&b.id===host?1:0))*(mainFirst?-1:1)||Number(a.kind==='gun')-Number(b.kind==='gun')||a.id-b.id);
}
