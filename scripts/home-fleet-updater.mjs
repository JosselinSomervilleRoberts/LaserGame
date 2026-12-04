import {createHash,randomInt} from 'node:crypto';
import {mkdir,writeFile,rename} from 'node:fs/promises';
import {UpdateCoordinator,validUpdateKeys} from './update-coordinator.mjs';
import {HomeOtaServer} from './home-ota-server.mjs';
import {ConnectionError} from './real-source.mjs';
import {configuredPassword} from './ota-source.mjs';

export class HomeFleetUpdater extends UpdateCoordinator {
  constructor(options={}){
    super(options);
    const request=this.request;
    // Only OTA coordination closes API sockets after each bounded read. Normal
    // UI pooling and receiver image pulls are independent of this adapter.
    this.request=function(config,path,requestOptions={}){
      const headers=Object.fromEntries(Object.entries(requestOptions.headers??{}).filter(([name])=>name.toLowerCase()!=='connection'));
      headers.Connection='close';
      return request.call(this,config,path,{...requestOptions,headers});
    };
    this.homeServer=options.homeServer??new HomeOtaServer();this.homeJournal=options.homeJournal??new URL('../.local/home-ota.json',import.meta.url);
  }
  async start(input){
    if(this.active())throw new ConnectionError('OTA_BUSY','A batch is already running');
    this.password='';
    if(input.transport!==undefined&&input.transport!=='home')throw new ConnectionError('INVALID_REQUEST','Main relay was removed; use home OTA or checked USB');
    if(!validUpdateKeys(input.keys))throw new ConnectionError('INVALID_SELECTION','Select valid, unique gun/target IDs');
    const retry=input.retryJobId!==undefined;
    if(retry&&(!Number.isInteger(input.retryJobId)||this.job?.jobId!==input.retryJobId||!['failed','cancelled'].includes(this.job.state)||
       this.job.hostPlayer!==input.expectedHostPlayer||this.job.term!==input.expectedMainTerm||input.keys.length!==1||
       !this.job.devices.some(d=>d.state==='failed'&&input.keys[0]===d.kind+':'+d.id)))
      throw new ConnectionError('SOURCE_CHANGED','The captured failed job changed; no retry dispatched');
    if(input.confirmed!==true)throw new ConnectionError('UPDATE_CONFIRMATION','Confirm stable power and stopped games');
    this.starting=true;this.stopRequested=false;
    try{
      const password=input.password||configuredPassword();
      if(typeof password!=='string'||!password.length||Buffer.byteLength(password)>63)throw new ConnectionError('OTA_PASSWORD_REQUIRED','Configure the private OTA password');
      let report;const readyBudget={deadline:this.now()+30000,samples:0};
      for(let attempt=0;attempt<20;++attempt){
        this.checkOpen();this.checkStop();
        if(this.now()>=readyBudget.deadline)throw new ConnectionError('HOME_OTA_STATUS','Home update readiness expired; no device dispatched');
        try{report=await this.readUpdateInfo();break;}
        catch(error){if(!['HOST_BUSY','TIMEOUT'].includes(error.code)||attempt===19)throw error;await this.wait(300);}
      }
      if(report.mainPlayer!==input.expectedHostPlayer||report.mainTerm!==input.expectedMainTerm)
        throw new ConnectionError('SOURCE_CHANGED','Main changed during home update preflight; no device dispatched');
      const initial=await this.readinessSnapshot(readyBudget,input.keys);
      if(initial.hostPlayer!==report.mainPlayer||initial.mainPlayer!==report.mainPlayer||initial.mainTerm!==report.mainTerm)
        throw new ConnectionError('SOURCE_CHANGED','Main changed during home update readiness');
      if(initial.meta?.gameEnded===false||initial.devices.some(d=>d.kind==='gun'&&d.online&&d.playing))
        throw new ConnectionError('UPDATE_GAME_ACTIVE','Stop the match before home OTA');
      if(initial.devices.some(d=>input.keys.includes(d.kind+':'+d.id)&&d.online&&d.statusFresh!==false&&Number.isInteger(d.firmwareCode)&&d.firmwareCode>=100&&d.firmwareCode<413))
        throw new ConnectionError('HOME_OTA_USB_REQUIRED','Selected old boards need checked USB installation first; no device was dispatched');
      const {data,plan}=await this.readyPlan(initial,input.keys,{allowLocalMain:true},readyBudget);
      if(data.hostPlayer!==data.mainPlayer||data.hostPlayer!==input.expectedHostPlayer||data.mainTerm!==input.expectedMainTerm)
        throw new ConnectionError('SOURCE_CHANGED','Select the exact current Main for home OTA');
      if(data.testMode!==false)throw new ConnectionError('HOME_OTA_TESTING','Stop independent testing before home OTA');
      if(!data.home?.connected)throw new ConnectionError('HOME_OTA_NETWORK','Main must be connected to home Wi-Fi');
      if(plan.some(p=>data.devices.find(d=>d.kind===p.kind&&d.id===p.id)?.firmwareCode<413))
        throw new ConnectionError('HOME_OTA_USB_REQUIRED','Selected old boards need checked USB installation first; no device was dispatched');
      const images=[];
      for(const kind of new Set(plan.map(d=>d.kind))){const manifest=this.image(kind),bytes=this.read(manifest.path);
        if(manifest.homeOtaV1!==true||bytes.length!==manifest.bytes||createHash('sha256').update(bytes).digest('hex')!==manifest.sha256)
          throw new ConnectionError('INVALID_FIRMWARE','Build and verify home-OTA firmware first');
        images.push({...manifest,kind,bytes,md5:createHash('md5').update(bytes).digest('hex')});}
      this.password=password;
      this.job={jobId:randomInt(1,0x7fffffff),state:'preparing',transport:'home',hostPlayer:data.mainPlayer,term:data.mainTerm,index:0,
        devices:plan.map(d=>({...d,state:'queued'})),error:null,parallel:3};
      let builds;
      if(retry){
        const selected=plan[0],observed=data.devices.find(d=>d.kind===selected.kind&&d.id===selected.id);
        builds=await this.probeBuilds(this.job,password,[selected.id],selected.kind==='target'?selected.id:0,readyBudget.deadline);
        const build=builds.builds.find(d=>d.kind===selected.kind&&d.id===selected.id);
        if(!build?.fingerprint||build.firmwareCode!==observed.firmwareCode)
          throw new ConnectionError('BUILD_RECOVERY_UNVERIFIED','Retry requires a fresh running-build report; no firmware was dispatched');
      }else builds=await this.selectedBuilds(this.job,password,plan,images,data.devices,readyBudget.deadline);
      for(const d of this.job.devices){const image=images.find(i=>i.kind===d.kind),build=builds.builds.find(b=>b.kind===d.kind&&b.id===d.id);
        const observed=data.devices.find(b=>b.kind===d.kind&&b.id===d.id);
        if(input.force!==true&&build?.firmwareCode===image.firmwareCode&&build.fingerprint?.toLowerCase()===image.md5.slice(0,16))d.state='skipped';
        else if(input.force!==true&&observed?.firmwareCode===image.firmwareCode&&(!build?.fingerprint||build.firmwareCode!==observed.firmwareCode)){
          d.state='failed';d.error='Current-version build identity unavailable; firmware was not resent';
        }
      }
      const endpoint=await this.homeServer.start(data.home.ip,password);
      await this.persistHome();
      this.runHome(images,endpoint).catch(error=>{this.job.state='failed';this.job.error=error.message;});
      return this.status();
    }catch(error){
      if(this.job?.transport==='home'&&!['complete','failed','cancelled'].includes(this.job.state)){
        this.job.state='failed';this.job.error=error.message;
        for(const d of this.job.devices)if(d.state==='queued')d.state='cancelled';
      }
      await this.homeServer.close();this.password='';throw error;
    }
    finally{this.starting=false;}
  }
  async persistHome(){
    const path=this.homeJournal,temporary=new URL(path.href+'.tmp');
    await mkdir(new URL('.',path),{recursive:true});await writeFile(temporary,JSON.stringify(this.job),{mode:0o600});await rename(temporary,path);
  }
  async homeStatus(device){
    const reply=await this.request({password:this.password},'/api/home?t='+device.token);
    if(reply.status!==200)throw new ConnectionError('HOME_OTA_STATUS','Home job status unavailable');
    let r;try{r=JSON.parse(reply.text);}catch{throw new ConnectionError('HOME_OTA_STATUS','Invalid home job status');}
    if(r.mainPlayer!==this.job.hostPlayer||r.mainTerm!==this.job.term||r.token!==device.token)
      throw new ConnectionError('SOURCE_CHANGED','Home update authority/job changed');
    if(r.state===0)throw new ConnectionError('HOME_OTA_STATUS','The dispatch record has not been observed; outcome remains unknown');
    if(r.kind!==device.kind||r.id!==device.id)throw new ConnectionError('SOURCE_CHANGED','Home receiver identity changed');
    if(![1,2,4,5].includes(r.state)||typeof r.online!=='boolean'||!Number.isInteger(r.firmwareCode)||!Number.isInteger(r.lastFlashToken))
      throw new ConnectionError('HOME_OTA_STATUS','Invalid home job proof');
    if(r.memory!==undefined){const m=r.memory;
      if(!m||!Number.isInteger(m.heap)||m.heap<0||m.heap>81920||!Number.isInteger(m.maxBlock)||m.maxBlock<0||m.maxBlock>m.heap||!Number.isInteger(m.monitorBytes)||m.monitorBytes<0||m.monitorBytes>5910)
        throw new ConnectionError('HOME_OTA_STATUS','Invalid home RAM observation');
    }
    return r;
  }
  async dispatchHome(device,image,endpoint){
    this.checkStop();this.checkOpen();
    const data=await this.readinessSnapshot({deadline:this.now()+30000,samples:0},[device.kind+':'+device.id]);
    if(data.hostPlayer!==this.job.hostPlayer||data.mainPlayer!==this.job.hostPlayer||data.mainTerm!==this.job.term||data.testMode!==false||
       data.meta?.gameEnded===false||data.devices.some(d=>d.kind==='gun'&&d.online&&d.playing))throw new ConnectionError('SOURCE_CHANGED','Main/game changed before home dispatch');
    const observed=data.devices.find(d=>d.kind===device.kind&&d.id===device.id);
    device.mainMemoryBefore={heap:Number.isInteger(data.heap)?data.heap:null,maxBlock:null,monitorBytes:null};
    if(!observed?.online||observed.statusFresh===false||observed.firmwareCode<413||observed.controlReady===false&&!(device.kind==='gun'&&device.id===this.job.hostPlayer))
      throw new ConnectionError('HOME_OTA_OFFLINE','Selected home receiver is no longer ready');
    do{device.token=randomInt(1,0x1000000);}while(device.token===observed.lastFlashToken||device.kind==='gun'&&device.id===this.job.hostPlayer&&device.token===data.lastFlashToken||this.homeServer.jobs.has(device.token));
    device.state='preparing';device.expectedFirmware=image.firmwareCode;
    const transfer=this.homeServer.add({kind:device.kind,id:device.id,token:device.token,main:this.job.hostPlayer,term:this.job.term},image);
    await this.persistHome(); // Durable intent before any radio dispatch; never resume automatically.
    const spec=endpoint.address.split('.').concat(endpoint.port,image.bytes.length,image.firmwareCode).join(',');
    // Exactly one POST. A lost reply is not permission to submit it again.
    let reply;const dispatchDeadline=this.now()+30000;
    for(let attempt=0;attempt<60;++attempt){
      if(attempt&&this.now()>=dispatchDeadline)break;
      reply=undefined;
      try{reply=await this.request({password:this.password},'/api/home',{method:'POST',body:new URLSearchParams({kind:device.kind,id:device.id,token:device.token,
        job:spec,scope:this.job.hostPlayer+','+this.job.term}).toString()});}
      catch(error){reply=undefined;device.dispatchUnknown=true;device.dispatchError=error.message;break;} // Lost reply never repeats a POST.
      let rejected;try{rejected=JSON.parse(reply.text);}catch{}
      const memoryOnly=reply.status===503&&rejected?.error?.message==='Home dispatch memory busy; receiver untouched'&&
        Number.isInteger(rejected.memory?.heap)&&rejected.memory.required===12422&&typeof rejected.memory.largeSnapshot==='boolean';
      if(!memoryOnly)break;
      device.mainMemoryRejection=rejected.memory;
      if(attempt===59||this.now()>=dispatchDeadline)break;
      await this.wait(Math.min(500,dispatchDeadline-this.now()));this.checkStop();this.checkOpen();
      const scope=await this.readScope();
      if(scope.mainPlayer!==this.job.hostPlayer||scope.mainTerm!==this.job.term){
        transfer.state='cancelled';throw new ConnectionError('SOURCE_CHANGED','Main scope could not be verified after a RAM rejection; no dispatch repeated');
      }
    }
    if(reply&&reply.status!==202){
      transfer.state='cancelled';try{const rejected=JSON.parse(reply.text);if(reply.status===503&&Number.isInteger(rejected.memory?.heap)&&rejected.memory.required===12422&&typeof rejected.memory.largeSnapshot==='boolean')device.mainMemoryRejection=rejected.memory;}catch{}
      throw new ConnectionError('HOME_OTA_DISPATCH','Main rejected home dispatch (HTTP '+reply.status+'): '+reply.text);
    }
    if(reply){let accepted;try{accepted=JSON.parse(reply.text);}catch{}
      if(accepted?.token!==device.token||accepted.mainPlayer!==this.job.hostPlayer||accepted.mainTerm!==this.job.term||accepted.kind!==device.kind||accepted.id!==device.id){
        device.dispatchUnknown=true;device.dispatchError='Home dispatch receipt was not confirmed';
      }
    }
    device.state='waiting';device.dispatched=true;await this.persistHome();
    return transfer;
  }
  async waitHome(device,image,transfer){
    const deadline=this.now()+180000;let lastError;
    while(this.now()<deadline){
      this.checkOpen();
      if(transfer.state==='uploading')device.state='uploading';else if(transfer.state==='verifying')device.state='verifying';
      device.progress=Math.floor(100*Math.max(0,Math.min(image.bytes.length,transfer.sent))/image.bytes.length);
      try{const r=await this.homeStatus(device);
        if(r.state===5&&r.online&&r.firmwareCode===image.firmwareCode&&r.lastFlashToken===device.token){device.mainMemoryAfter=r.memory??{heap:null,maxBlock:null,monitorBytes:null};device.state='verifying';return;}
        if(r.state===4)throw new ConnectionError('HOME_OTA_FAILED','Receiver failed/interrupted; firmware outcome needs inspection');
      }catch(error){lastError=error;
        if(error.code==='SOURCE_CHANGED'){this.stopRequested=true;device.dispatchUnknown=true;}
        else if(!['TIMEOUT','NETWORK_UNREACHABLE','CONNECTION_REFUSED','HOME_OTA_STATUS'].includes(error.code))throw error;
      }
      await this.wait(500);
    }
    throw new ConnectionError('HOME_OTA_TIMEOUT','No exact post-reboot proof; no automatic upload retry'+(lastError?': '+lastError.message:''));
  }
  async runHome(images,endpoint){
    let failures=this.job.devices.filter(d=>d.state==='failed').length;
    const deviceFailure=(device,error)=>{
      if(error.code==='OTA_STOPPED'&&!device.dispatched){device.state='cancelled';return true;}
      device.state='failed';device.error=error.message;++failures;
      // Only receiver-local failures may continue. Authority, storage and
      // source errors stop dispatch; uncertain programming is never repeated.
      return this.stopRequested||this.closed||!['HOME_OTA_OFFLINE','HOME_OTA_DISPATCH','HOME_OTA_FAILED','HOME_OTA_TIMEOUT',
        'BUILD_RECOVERY_UNVERIFIED','BUILD_PROBE_BUSY','MAIN_RECOVERY_UNVERIFIED','MAIN_MEMORY_LOW',
        'HOST_BUSY','TIMEOUT','NETWORK_UNREACHABLE','CONNECTION_REFUSED','UPDATE_REPORTS_UNAVAILABLE'].includes(error.code);
    };
    try{
      const receivers=this.job.devices.filter(d=>d.state==='queued'&&!(d.kind==='gun'&&d.id===this.job.hostPlayer));
      const main=this.job.devices.find(d=>d.kind==='gun'&&d.id===this.job.hostPlayer&&d.state==='queued');
      for(let offset=0;offset<receivers.length;offset+=3){
        this.checkStop();const wave=receivers.slice(offset,offset+3),running=[];let fatal;
        for(const device of wave){
          const image=images.find(i=>i.kind===device.kind);
          try{const transfer=await this.dispatchHome(device,image,endpoint);running.push({device,image,transfer});}
          catch(error){
            if(deviceFailure(device,error)){fatal=error;break;}
            // A failed receiver does not authorize dispatch on an unknown Main.
            try{const scope=await this.readScope();if(scope.mainPlayer!==this.job.hostPlayer||scope.mainTerm!==this.job.term)
              throw new ConnectionError('SOURCE_CHANGED','Main changed after a receiver failure');}
            catch(scopeError){fatal=scopeError;break;}
          }
        }
        this.job.state='uploading';
        // Admit the whole wave before progress reads consume Main TCP memory.
        const settled=await Promise.allSettled(running.map(r=>this.waitHome(r.device,r.image,r.transfer)));
        for(let i=0;i<settled.length;++i)if(settled[i].status==='rejected'&&deviceFailure(running[i].device,settled[i].reason))fatal??=settled[i].reason;
        await this.settleHomeTransfers();
        if(fatal&&fatal.code!=='OTA_STOPPED')throw fatal;
        // All pulls settle before build probes; Main never allocates per-board build tables.
        for(let i=0;i<settled.length;++i)if(settled[i].status==='fulfilled'){
          const {device,image}=running[i];
          try{let exact=false;
            for(let attempt=0;attempt<2;++attempt){
              const before=await this.homeStatus(device);
              if(before.state!==5||!before.online||before.firmwareCode!==image.firmwareCode||before.lastFlashToken!==device.token)throw new ConnectionError('BUILD_RECOVERY_UNVERIFIED','Receiver reboot proof changed before identity retry');
              const result=await this.probeBuilds(this.job,this.password,[device.id],device.kind==='target'?device.id:0),build=result.builds.find(b=>b.kind===device.kind&&b.id===device.id);
              if(build?.fingerprint){
                if(build.firmwareCode!==image.firmwareCode||build.fingerprint.toLowerCase()!==image.md5.slice(0,16))throw new ConnectionError('BUILD_RECOVERY_UNVERIFIED','Installed home OTA build differs from the selected image');
                exact=true;break;
              }
              if(!attempt)await this.wait(1000); // One fresh nonce, never another image/dispatch.
            }
            if(!exact)throw new ConnectionError('BUILD_RECOVERY_UNVERIFIED','Installed home OTA build identity is unavailable');
            const proof=await this.homeStatus(device);if(proof.state!==5||!proof.online||proof.lastFlashToken!==device.token)throw new ConnectionError('BUILD_RECOVERY_UNVERIFIED','Receiver reboot proof changed');
            device.state='complete';this.homeServer.jobs.get(device.token).state='complete';
          }catch(e){if(deviceFailure(device,e)){fatal??=e;break;}}
        }
        await this.persistHome();if(fatal)throw fatal;
      }
      if(main){
        this.checkStop();const image=images.find(i=>i.kind==='gun');
        try{const transfer=await this.dispatchHome(main,image,endpoint);
          this.job.index=this.job.devices.indexOf(main);this.job.state='uploading';await this.waitHome(main,image,transfer);
          await this.verifyMainRecovery(main,image);main.state='complete';
        }catch(error){if(deviceFailure(main,error))throw error;}
      }
      this.job.state=this.stopRequested?'cancelled':failures?'failed':'complete';
      if(failures){const first=this.job.devices.find(d=>d.state==='failed');this.job.error=failures+' device update'+(failures===1?'':'s')+
        ' not confirmed; other selected devices were attempted. '+first.kind+' '+first.id+': '+first.error;}
    }catch(error){
      this.job.state=error.code==='OTA_STOPPED'?'cancelled':'failed';this.job.error=error.message;
      for(const d of this.job.devices)if(['preparing','waiting','uploading','verifying','restarting'].includes(d.state)){d.state='failed';d.error??=error.message;}
    }
    finally{
      for(const d of this.job.devices)if(d.state==='queued')d.state='cancelled';
      try{await this.settleHomeTransfers();await this.persistHome();}finally{await this.homeServer.close();this.password='';}
    }
  }
  async settleHomeTransfers(){
    // Keep active pulls inside the three-job bound even when their reboot/job
    // proof fails. Stop or a global error never cuts an already streaming image.
    try{while([...this.homeServer.jobs.values()].some(t=>t.state==='uploading')){
      this.job.waitReason='Waiting for active downloads to settle';await this.wait(500);
    }}finally{delete this.job.waitReason;}
  }
  async verifyMainRecovery(main,image){
    const deadline=this.now()+30000;let lastError;
    try{
      for(let attempt=0;attempt<60&&this.now()<deadline;++attempt){
        try{
          const proof=await this.homeStatus(main);
          if(proof.state!==5||!proof.online||proof.firmwareCode!==image.firmwareCode||proof.lastFlashToken!==main.token)
            throw new ConnectionError('MAIN_RECOVERY_UNVERIFIED','Main reboot/job proof changed');
          const data=await this.snapshot(deadline,1),report=await this.readUpdateInfo(),self=data.devices.find(d=>d.kind==='gun'&&d.id===main.id);
          if(data.hostPlayer!==main.id||data.mainPlayer!==main.id||data.mainTerm!==this.job.term||report.mainPlayer!==main.id||report.mainTerm!==this.job.term)
            throw new ConnectionError('SOURCE_CHANGED','Main changed during recovery');
          if(!self?.online||self.statusFresh===false||self.firmwareCode!==image.firmwareCode||data.lastFlashToken!==main.token||
             report.runningImage?.md5!==image.md5||report.runningImage?.size!==image.bytes.length)
            throw new ConnectionError('MAIN_RECOVERY_UNVERIFIED','Main needs exact image/reboot and fresh full feed');
          if(report.memory.heap>=12422&&report.memory.maxBlock>=6166){main.mainMemoryAfter={...report.memory};await this.onVerifiedMain(data);return;}
        }catch(error){
          if(!['HOST_BUSY','TIMEOUT','NETWORK_UNREACHABLE','CONNECTION_REFUSED','UPDATE_REPORTS_TIMEOUT'].includes(error.code))throw error;
          lastError=error;
        }
        this.job.waitReason='Waiting for Main RAM and fresh full monitoring';
        await this.wait(Math.min(500,Math.max(0,deadline-this.now())));this.checkOpen();
      }
      throw new ConnectionError('MAIN_MEMORY_LOW','Main recovery RAM did not settle within30 seconds; no firmware was repeated'+(lastError?': '+lastError.message:''));
    }finally{delete this.job.waitReason;}
  }
  async stop(scope={}){
    if(!this.active())return this.status();
    if(scope.expectedHostPlayer!==this.job.hostPlayer||scope.expectedMainTerm!==this.job.term||scope.expectedJobId!==this.job.jobId)
      throw new ConnectionError('SOURCE_CHANGED','A different batch is active; nothing cancelled');
    this.stopRequested=true;this.job.stopRequested=true;this.job.stopDetail='No more dispatches; all already dispatched flashes settle before stopping';return this.status();
  }
}
