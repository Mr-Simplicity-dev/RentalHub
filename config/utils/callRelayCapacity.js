const fs=require('node:fs');
function localRelayCapacity(read=fs.readFileSync){
  try{
    let config;try{config=read('/etc/turnserver.conf','utf8');}catch{config=read('/etc/rentalhub-relay-capacity.conf','utf8');}const number=key=>{const match=config.match(new RegExp('^\\s*'+key+'\\s*=\\s*(\\d+)\\s*$','m'));return match?Number(match[1]):null;};
    const min=number('min-port'),max=number('max-port'),quota=number('total-quota'),bandwidth=number('bps-capacity');
    if(!Number.isInteger(min)||!Number.isInteger(max)||min<1024||max>65535||max<min)return null;
    const used=new Set();for(const file of ['/proc/net/udp','/proc/net/udp6']){let raw;try{raw=read(file,'utf8');}catch(e){if(file.endsWith('udp6'))continue;throw e;}for(const line of raw.trim().split('\n').slice(1)){const port=parseInt(line.trim().split(/\s+/)[1]?.split(':').at(-1),16);if(port>=min&&port<=max)used.add(port);}}
    const portCount=max-min+1,capacity=quota>0?Math.min(portCount,quota):portCount;
    return {occupiedPorts:used.size,capacity,configuredQuota:quota,bandwidthLimitBytesPerSecond:bandwidth,utilization:Math.min(1,used.size/capacity)};
  }catch{return null;}
}
module.exports={localRelayCapacity};
