"use strict"
const batchPanel=el('batch'), batchAction=el('batch-action'), batchKind=el('batch-kind')
const batchInfo=el('batch-info'), batchProgress=el('batch-progress')
let queue=[], exportsList=[], stopping=false
function acceptFiles(files){
    if(busy) return
    const images=Array.from(files).filter(f=>f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(f.name))
    if(!images.length) return hint('请选择图片文件')
    if(queue.length && exportsList.length && !confirm('替换当前队列？尚未下载的批处理结果将被清除。')) return
    if(images.length===1){
        clearBatch()
        return openFile(images[0])
    }
    exportsList=[]
    batchPanel.hidden=false
    el('batch-export').disabled=true
    el('batch-start').textContent='开始处理'
    batchAction.value=preferredAction==='decrypt'?'decode':preferredAction==='none'?'encode':'auto'
    el('batch-list').replaceChildren()
    queue=images.map(file=>{
        const row=document.createElement('li'), title=document.createElement('span'), state=document.createElement('small')
        title.textContent=title.title=file.name
        state.textContent='等待处理'
        row.append(title,state)
        el('batch-list').append(row)
        return {file,state}
    })
    el('batch-count').textContent='文件列表（'+queue.length+'）'
    batchProgress.max=queue.length
    batchProgress.value=0
    batchHelp()
    openFile(images[0],true)
}
function batchHelp(){
    batchKind.hidden=batchAction.value==='decode'
    const auto=batchAction.value==='auto'?'有标记或符合旧版文件名的图解开一层，其余图片混淆。':''
    batchInfo.textContent='已选择 '+queue.length+' 张。'+auto+(batchKind.hidden?'每张解开一层。':batchKind.value==='full'?'仅导出标准全图。':'沿用下方预览设置。未检出人脸或使用手动选区时仅导出标准全图。')
}
batchAction.onchange=batchKind.onchange=batchHelp
el('batch-clear').onclick=()=>{
    if(exportsList.length && !confirm('清空文件列表和批处理结果？')) return
    clearBatch()
}
function clearBatch(){
    queue=[];exportsList=[]
    el('batch-list').replaceChildren()
    batchPanel.hidden=true
}
async function batchEncode(){
    let reason=''
    if(batchKind.value==='full') reason='仅全图'
    else if(mode.value==='manual') reason='仅全图 · 手动选区需逐张处理'
    else if(faceMode()){
        try{
            await detectFaces()
            if(!faces.length) reason='仅全图 · 未识别人脸'
        }catch{reason='仅全图 · 检测失败'}
    }
    if(reason){
        await step(false)
        return reason
    }
    await transform(false)
    if(!pair) throw Error('生成预览失败')
    return pair.uncovered?'已生成 · 预览覆盖整张原图':'全图 + 预览图'
}
function lockBatch(lock){
    busy=lock
    for(const node of document.querySelectorAll('.tools,.settings-panel,.bottom,#img-container > .grid')) node.inert=lock
    for(const id of ['batch-start','batch-clear','batch-action','batch-kind']) el(id).disabled=lock
    el('batch-export').disabled=lock || !exportsList.length
    el('batch-stop').hidden=!lock
    el('batch-stop').disabled=false
}
el('batch-stop').onclick=()=>{
    stopping=true
    el('batch-stop').disabled=true
    batchInfo.textContent='处理完当前文件后停止…'
}
el('batch-start').onclick=async()=>{
    if(busy || !queue.length) return
    clearTimeout(scheduled)
    stopping=false
    exportsList=[]
    lockBatch(true)
    batchProgress.value=0
    let failed=0, partial=0
    for(const item of queue) item.state.textContent='等待处理'
    try{
        for(const {file,state} of queue){
            if(stopping) break
            state.textContent='处理中'
            batchInfo.textContent='正在处理 '+(batchProgress.value+1)+' / '+queue.length+' · '+file.name
            try{
                const status=await loadInput(file,false,batchAction.value)
                if(!result || original!==file) throw Error('没有生成结果')
                if(pair) exportsList.push({name:outputName(true,pair.standard),blob:pair.standard})
                const name=pair || lastStep==='decrypt'?outputName(false,current):outputName(true,current)
                exportsList.push({name,blob:current})
                if(status.startsWith('仅全图 ·')) partial++
                state.textContent=status
            }catch(err){
                failed++
                state.textContent='失败 · '+err.message
            }
            batchProgress.value++
            await new Promise(resolve=>setTimeout(resolve,10))
        }
    }finally{
        lockBatch(false)
        el('auto-'+preferredAction).checked=true
        el('batch-start').textContent='重新处理'
        batchInfo.textContent=(batchProgress.value<queue.length?'已停止':'处理完成')+' · 成功 '+(batchProgress.value-failed)+' / '+queue.length+' 张，失败 '+failed+' 张，输出 '+exportsList.length+' 个文件。'+(partial?'其中 '+partial+' 张仅生成全图。':'')+'调整参数后请重新处理。'
        if(failed || partial) batchPanel.querySelector('details').open=true
    }
}

// PNG 已经压缩，ZIP 用存储模式逐文件计算 CRC，避免同时展开所有图片。
const zipTable=Uint32Array.from({length:256},(_,v)=>{
    for(let i=0;i<8;i++) v=(v>>>1)^((v&1)?0xedb88320:0)
    return v
})
async function createZip(items){
    const files=[],directory=[],used=new Set(), encoder=new TextEncoder()
    let offset=0,dirSize=0
    if(items.length>=65535) throw Error('文件过多，请分批下载')
    const now=new Date()
    for(const {name,blob} of items){
        if(stopping) return null
        let clean=name.replace(/[\\/:*?"<>|]/g,'_'),unique=clean,n=1
        while(used.has(unique.toLowerCase())) unique=clean.slice(0,-4)+' ('+(++n)+')'+clean.slice(-4)
        used.add(unique.toLowerCase())
        const label=encoder.encode(unique)
        const local=new Uint8Array(30+label.length), central=new Uint8Array(46+label.length)
        const lh=new DataView(local.buffer),ch=new DataView(central.buffer)
        let crc=0xffffffff
        for(let i=0;i<blob.size;i+=1048576){
            const bytes=new Uint8Array(await blob.slice(i,i+1048576).arrayBuffer())
            for(const byte of bytes) crc=zipTable[(crc^byte)&255]^(crc>>>8)
        }
        lh.setUint32(0,0x04034b50,true)
        lh.setUint16(4,20,true)
        lh.setUint16(6,0x800,true)
        lh.setUint16(10,(now.getHours()<<11)|(now.getMinutes()<<5)|(now.getSeconds()>>1),true)
        lh.setUint16(12,((now.getFullYear()-1980)<<9)|((now.getMonth()+1)<<5)|now.getDate(),true)
        lh.setUint32(14,crc^0xffffffff,true)
        lh.setUint32(18,blob.size,true);lh.setUint32(22,blob.size,true)
        lh.setUint16(26,label.length,true)
        local.set(label,30)
        ch.setUint32(0,0x02014b50,true);ch.setUint16(4,20,true)
        central.set(local.subarray(4,30),6)
        ch.setUint32(42,offset,true)
        central.set(label,46)
        files.push(local,blob);directory.push(central)
        offset+=local.length+blob.size
        dirSize+=central.length
        if(offset+dirSize+22>=0xffffffff) throw Error('ZIP 超过 4 GB，请分批处理')
        batchInfo.textContent='正在打包 '+directory.length+' / '+items.length
    }
    const end=new DataView(new ArrayBuffer(22))
    end.setUint32(0,0x06054b50,true)
    end.setUint16(8,items.length,true);end.setUint16(10,items.length,true)
    end.setUint32(12,dirSize,true);end.setUint32(16,offset,true)
    return new Blob([...files,...directory,end.buffer],{type:'application/zip'})
}
el('batch-export').onclick=async()=>{
    if(busy || !exportsList.length) return
    clearTimeout(scheduled)
    stopping=false
    lockBatch(true)
    const summary=batchInfo.textContent
    try{
        const archive=await createZip(exportsList)
        batchInfo.textContent=summary
        if(!archive || stopping) return
        const link=document.createElement('a')
        link.href=URL.createObjectURL(archive)
        link.download='小番茄批处理_'+Date.now()+'.zip'
        link.click()
        setTimeout(()=>URL.revokeObjectURL(link.href),60000)
    }catch(err){batchInfo.textContent=err.message}
    finally{lockBatch(false)}
}
