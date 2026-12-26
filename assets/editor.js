"use strict"
const el = id => document.getElementById(id)
const mode = el('mode'), overlay = el('overlay'), size = el('size')
const key = 'TomatoRegions'
const fullKey='TomatoFull'
const effect=el('effect')
const marking=()=>effect.value!=='off'

let encryptedSteps=0, decryptedSteps=0, lastStep=''
function stepStatus(){
    const steps=el('steps')
    steps.hidden=!encryptedSteps && !decryptedSteps
    steps.textContent='本次操作 · 混淆 '+encryptedSteps+' 次 / 解混淆 '+decryptedSteps+' 次'
}
// 只在读入文件时更新，生成预览和逐层操作不改变原文件的识别结果。
function showInputStatus(raw,full,legacy,marker){
    const panel=el('face-info')
    panel.hidden=false
    if(raw!==undefined){
        try{
            const data=JSON.parse(raw)
            if(data.w!==img.naturalWidth || data.h!==img.naturalHeight ||
                ![1,2,3].includes(data.v) || !Array.isArray(data.polys) || !data.polys.length)
                throw Error()
            const face=data.outside && data.polys.some(p=>[12,36].includes(p.length))
            panel.textContent=face?'识别到人脸保留信息':'识别到局部混淆信息'
        }catch{panel.textContent='混淆信息异常'}
    }else if(full) panel.textContent='识别到全图混淆标记'
    else if(legacy) panel.textContent='未识别到混淆标记 · 文件名匹配旧版'
    else panel.textContent=marker===undefined?'未识别到混淆标记':'混淆标记与图片不匹配'
}
let pair=null, source=null, scheduled
function queuePreview(){
    clearTimeout(scheduled)
    if(!source || (!pair && (saved || result))) return
    el('inspect').disabled=true
    el('copy-save').disabled=el('save').disabled=true
    hint('正在更新预览…')
    scheduled=setTimeout(()=>run(async()=>{
        if(mode.value!=='all' && !regions().length){
            const keepFaces=faces, keepBoxes=boxes
            if(pair) await display(original,null,false)
            faces=keepFaces; boxes=keepBoxes
            return refresh()
        }
        await transform(false)
    }),160)
}
let original, current, saved, detector, busy = false, result = false
let faces = [], boxes = [], start, draft
const faceMode = () => mode.value==='outside'
const editing = () => current && (pair || (!saved && !result)) && mode.value !== 'all'
const hint = msg => el('hint').textContent = msg

async function run(task) {
    if (busy) return
    clearTimeout(scheduled)
    busy = true
    hint('正在本地处理…')
    document.querySelector('.card').inert = true
    try { await task() }
    catch(e) { console.error(e); refresh(e.message || '处理失败，请重试') }
    finally { busy = false; document.querySelector('.card').inert = false }
}

function regions() {
    const polygons = faceMode() ? faces.map(points => {
        const center = [0,1].map(i => Math.round(points.reduce((s,p)=>s+p[i],0)/points.length))
        return points.map(p => p.map((v,i)=>center[i]+Math.round((v-center[i])*size.value/100)))
    }) : []
    return polygons.concat(boxes, draft ? [draft] : [])
}

function refresh(message) {
    const edit = editing()
    el('copy-standard').disabled=el('standard').disabled=!pair
    el('stage').hidden=!current
    el('left-empty').hidden=!!current
    el('full-img').hidden=!current
    const actionName=lastStep==='encrypt'?'混淆':'解混淆'
    el('full-status').textContent=pair?'全图混淆完成 · 可完整还原':current?(result?actionName+'前':'原图 · 等待处理'):'标准混淆 · 可完整还原'
    el('full-title').textContent=result&&!pair?'处理前':'全图混淆'
    el('right-title').textContent=result&&!pair?actionName+'结果':'预览图'
    const label=effect.selectedOptions[0].textContent
    const summary=faceMode()?'保留人脸，'+label+'其余区域':mode.value==='manual'?'手动选区 · '+label:'全图 · '+label
    el('summary').textContent=summary
    el('preview-status').textContent=pair?summary:result?'已'+actionName+'一次':saved?'已加载混淆图':current?'选区预览 · '+summary:'效果可调 · 仅影响右图'
    el('save').textContent=pair?'↓ 保存预览图':result?'↓ 保存结果':'↓ 保存预览图'
    stepStatus()
    for (const id of ['detect','scaleBox','engine','fadeBox']) el(id).hidden = !edit || !faceMode()
    for (const id of ['undo','clear']) el(id).hidden = !edit
    el('fadeValue').value=el('fade').value+'%'
    el('percent').value = size.value + '%'
    el('enc').disabled = el('dec').disabled = !current
    el('peek-tip').hidden=el('inspect').hidden=pair?.loss==null
    el('inspect').disabled=false
    el('copy-save').disabled=el('save').disabled = !result
    el('re').disabled = !original
    el('power').hidden=!marking()
    el('amount').value=el('strength').value
    el('dec').textContent='解混淆'
    overlay.hidden = !edit
    if(edit && pair && !draft) overlay.getContext('2d').clearRect(0,0,overlay.width,overlay.height)
    if (edit && (!pair || draft)) {
        const w = overlay.width = img.naturalWidth, h = overlay.height = img.naturalHeight
        const ctx = overlay.getContext('2d')
        if(faceMode() && faces.length){
            const info=selection(w,h)
            const soft=effect.value==='blur'
            const alpha=soft?featherMask(info,w,h):null
            const mask=soft?null:maskFor(info,w,h,effect.value==='pixel'?markRadius(w,h):0)
            const preview=ctx.createImageData(w,h)
            const pixels=new Uint32Array(preview.data.buffer)
            const purple=new Uint32Array(Uint8Array.of(105,64,226,98).buffer)[0]
            for(let i=0;i<pixels.length;i++){
                if(soft){
                    pixels[i]=purple
                    preview.data[i*4+3]=98*(1-alpha[i*4+3]/255)
                }else if(Boolean(mask[i])!==info.outside) pixels[i]=purple
            }
            ctx.putImageData(preview,0,0)
        } else {
            ctx.fillStyle = 'rgba(105,64,226,.37)'
            ctx.strokeStyle = '#00ffd0'
            ctx.lineWidth = Math.max(1, w / Math.max(1,img.width)*1.5)
            if (mode.value === 'outside' && regions().length) {
                ctx.fillRect(0,0,w,h)
                ctx.globalCompositeOperation = 'destination-out'
                ctx.fillStyle = 'black'
            }
            for (const points of regions()) {
                ctx.beginPath()
                for (const p of points) ctx.lineTo(...p)
                ctx.closePath()
                ctx.fill()
                ctx.save()
                ctx.globalCompositeOperation = 'source-over'
                ctx.stroke()
                ctx.restore()
            }
        }
    }
    if(message) return hint(message)
    if(result && !pair) return hint('当前结果在右侧。可以继续逐层处理，点击还原返回上传图。')
    if(pair?.uncovered) return hint('保留区域已覆盖全图，右侧预览将显示完整原图。')
    if(pair) return hint(pair.marked?'已生成两张 PNG。打码预览图不可逆，请保留全图混淆图用于解混淆。':
        pair.loss!=null?'已生成两张 PNG。普通小番茄可完整解开标准图，解开预览图约有 '+pair.loss+'% 的像素不同。本页可完整还原预览图原文件。':'两张 PNG 已生成。请使用标准混淆图进行通用解混淆。')
    if(saved) return hint('已识别局部混淆信息，可直接解混淆。')
    if(!current) return hint('每次混淆同时生成标准全图混淆图和预览图。设置仅影响预览图。')
    if(!edit) return hint(marking()?'预览图将全图打码。':'当前预览范围为全图，两张图的画面相同。')
    if(!regions().length) return hint(faceMode()?'未检测到人脸，请框选保留区域或切换预览范围。':'请拖动框选要处理的区域。')
    const status=faces.length?faceSource+' 检测到 '+faces.length+' 张人脸。':''
    const loss=faceMode()&&!marking()?'普通网页解预览图时，最多约 '+(100*maskFor(selection(img.naturalWidth,img.naturalHeight),img.naturalWidth,img.naturalHeight).reduce((a,b)=>a+b,0)/img.naturalWidth/img.naturalHeight).toFixed(2)+'% 的像素会变化。':''
    hint(status+'预览图中紫色区域将被'+(marking()?'打码。':'混淆。')+loss)
}

async function loadDetector() {
    if (!window.visionAPI && el('embeddedFace')) {
        const bundled = document.createElement('script')
        bundled.textContent = el('embeddedFace').textContent
        document.head.append(bundled)
    }
    if (!window.visionAPI) await new Promise((resolve,reject)=>{
        const script = document.createElement('script')
        script.src = 'assets/face.js'
        script.onload = resolve
        script.onerror = reject
        document.head.append(script)
    })
    const api = window.visionAPI
    const loader = URL.createObjectURL(new Blob([api.loader],{type:'text/javascript'}))
    const bytes = s => Uint8Array.from(atob(s), c=>c.charCodeAt(0))
    const url = URL.createObjectURL(new Blob([bytes(api.wasm)],{type:'application/wasm'}))
    try {
        return await api.FaceLandmarker.createFromOptions({
            wasmLoaderPath:loader,
            wasmBinaryPath:url
        },{baseOptions:{modelAssetBuffer:bytes(api.model)},runningMode:'IMAGE',numFaces:10})
    } finally { URL.revokeObjectURL(loader); URL.revokeObjectURL(url) }
}

async function detectFaces() {
    faces=[]
    if(el('engine').value!=='yolo'){
        try {await detectContours();faceSource='MediaPipe'}
        catch(e){if(el('engine').value==='mesh') throw e}
    }
    if(!faces.length && el('engine').value!=='mesh'){
        try {faces=await yoloFaces();faceSource='YOLOv8n'}
        catch(e){console.error(e);throw Error('YOLO 加载或运行失败，可手动框选或换用人脸轮廓模式。')}
    }
}
async function detectContours() {
    hint('正在本机检测人脸…')
    await new Promise(resolve=>setTimeout(resolve,30))
    try {
        detector ??= await loadDetector()
        const oval = [10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109]
        faces = detector.detect(source).faceLandmarks.map(face=>oval.map(i=>[
            Math.round(face[i].x*img.naturalWidth), Math.round(face[i].y*img.naturalHeight)
        ]))
    } catch(e) {
        console.error(e)
        faces = []
        throw Error('人脸模型运行失败，请检查 assets 文件夹或使用新版 Chrome。也可直接在图片上拖动框选。')
    }
}

async function display(blob, info, processed, outputs=null, prior=null) {
    const url = URL.createObjectURL(blob)
    const probe = new Image()
    probe.src = url
    try { await probe.decode() } catch { URL.revokeObjectURL(url); throw Error('无法读取此图片') }
    const old = img.src
    img.src = url
    await img.decode()
    if (old) URL.revokeObjectURL(old)

    const full=el('full-img')
    if(full.src) URL.revokeObjectURL(full.src)
    full.src=URL.createObjectURL(outputs?.standard || (processed ? (prior || current) : blob))
    await full.decode()
    if(outputs && !pair){encryptedSteps=1;lastStep='encrypt'}
    pair = outputs
    current = blob
    saved = info
    result = processed
    if(!outputs){ faces = []; boxes = [] }
    start = draft = null
    img.style.display = 'block'
    emptyState.style.display = 'none'
    imgContainer.classList.add('has-image')
    refresh()
}

function openFile(file, restore=false) {
    return run(()=>loadInput(file,restore))
}
async function loadInput(file,restore=false,batchAction=null) {
        const metadata = await extractPngMetadata(file) || {}
        const info = metadata[key]
        const marker=metadata[fullKey]
        delete metadata[fullKey]
        delete metadata[key]
        encryptedSteps=decryptedSteps=0
        lastStep=''
        await display(file,info === undefined ? null : {raw:info},false)
        original = file
        source=new Image()
        source.src=img.src
        await source.decode()
        originalPngMetadata = metadata
        img.exifdata = null
        originalExifData = originalImageFormat === 'jpeg' && file.type === 'image/jpeg' ? await extractExifData(img) : null
        // 只为本张图片切换模式，保留用户给下一张图片的偏好。
        el('auto-'+preferredAction).checked=true
        const action=restore?'none':preferredAction
        const full=marker==='gilbert-v1-'+img.naturalWidth+'x'+img.naturalHeight
        const legacy=originalImageFormat==='png' && /_标准混淆(?: \(\d+\))?\.png$/i.test(file.name||'')
        showInputStatus(info,full,legacy,marker)
        if(batchAction){
            if(batchAction==='decode' || (batchAction==='auto' && (info!==undefined || full || legacy))){
                await transform(true)
                return '已解开一层'
            }
            return batchEncode()
        }
        if(action==='encrypt' && (info!==undefined || full || legacy)){
            el('auto-decrypt').checked=true
            await transform(true)
            hint('已自动解开一层。如仍有混淆，可继续点击「解混淆」。')
            return
        }
        if (action === 'decrypt') return transform(true)
        if (editing() && faceMode()) await detectFaces()
        refresh()
        if (action === 'encrypt' && !saved && (!editing() || regions().length)) await transform(false)
}

// 用像素中心的扫描线交点生成选区，避免不同浏览器的抗锯齿差异。
function maskFor(info,w,h,block=0) {
    if (![1,2,3].includes(info.v) || info.w!==w || info.h!==h || typeof info.outside!=='boolean' ||
        !Array.isArray(info.polys) || !info.polys.length || info.polys.length>110)
        throw Error('图片尺寸或选区记录有误，请使用原始 PNG 文件')
    const mask = new Uint8Array(w*h)
    for (const points of info.polys) {
        if (!Array.isArray(points) || ![4,12,36].includes(points.length) ||
            !points.every(p=>Array.isArray(p) && p.length===2 && p.every(n=>Number.isInteger(n) && Math.abs(n)<=4*Math.max(w,h))))
            throw Error('选区坐标无效')
        if(info.v>=2 && points.length>4){
            mosaicEdge(mask,points,w,h,info.fade,info.v,block)
            continue
        }
        const ys = points.map(p=>p[1])
        for (let y=Math.max(0,Math.min(...ys)); y<Math.min(h,Math.max(...ys)); y++) {
            const xs = []
            let [a,b] = points.at(-1)
            for (const [x2,y2] of points) {
                if ((b>y)!==(y2>y)) xs.push(Math.min(w,Math.max(0,Math.ceil(a+(y+.5-b)*(x2-a)/(y2-b)-.5))))
                a=x2; b=y2
            }
            xs.sort((a,b)=>a-b)
            for(let i=0;i<xs.length;i+=2) mask.fill(1,y*w+xs[i],y*w+xs[i+1])
        }
    }
    return mask
}

async function transform(reverse) {
    const w=img.naturalWidth, h=img.naturalHeight
    let info = null
    if (reverse && saved) {
        try { info=JSON.parse(saved.raw); if (!info) throw Error() }
        catch { throw Error('选区记录已损坏，请使用原始 PNG') }
    } else if (!reverse && mode.value!=='all') {
        if (!regions().length) return refresh('请先检测人脸或手动框选')
        info=selection(w,h)
    }
    hint('正在处理图片…')
    await new Promise(resolve=>setTimeout(resolve,25))
    const canvas=document.createElement('canvas')
    canvas.width=w; canvas.height=h
    const ctx=canvas.getContext('2d')
    ctx.drawImage(reverse?img:source,0,0)
    const data=ctx.getImageData(0,0,w,h)
    const output=new Uint32Array(data.data.buffer), input=output.slice()
    if(!reverse && pair && marking()) return display(await applyMark(),null,true,{standard:pair.standard,marked:true})
    const order=gilbert2d(w,h)
    let count=order.length
    const dual=info && info.outside && (!reverse || info.patch!==undefined)
    const mask=info && maskFor(info,w,h)
    if(dual && reverse) restorePatch(input,mask,info.patch)
    let outputs=null
    if(!reverse){
        const shift=Math.round((Math.sqrt(5)-1)/2*count)
        for(let i=0;i<count;i++) output[order[(i+shift)%count]]=input[order[i]]
        ctx.putImageData(data,0,0)
        let standard=pair?.standard
        if(!standard){
            const png=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))
            if(!png) throw Error('标准图生成失败')
            standard=await injectPngMetadata(png,{[fullKey]:'gilbert-v1-'+w+'x'+h})
        }
        if(!standard) throw Error('标准图生成失败')
        outputs={standard,marked:marking()}
        if(marking()) return display(await applyMark(),null,true,outputs)
        if(!info) return display(standard,null,true,outputs)
        if(!dual) output.set(input)
    }
    if (info && !dual) {
        count=0
        for(const pos of order) if(Boolean(mask[pos])!==info.outside) order[count++]=pos
        if(count<2 || count===order.length && info.outside) throw Error('请调整选区，确保有可混淆的像素')
    }
    if(reverse || !dual){
    const offset=Math.round((Math.sqrt(5)-1)/2*count)
    for(let i=0;i<count;i++){
        const a=order[i], b=order[(i+offset)%count]
        if(reverse) output[a]=input[b]
        else output[b]=input[a]
    }
    }
    if(dual && !reverse){
        const length=mask.reduce((a,b)=>a+b,0)
        if(!length) throw Error('请调整人脸范围，确保画面还有可混淆区域')
        outputs.uncovered=length===count
        const patch=new Uint32Array(length)
        let changed=0,index=0
        for(let i=0;i<count;i++) if(mask[i]){
            patch[index++]=output[i]
            if(output[i]!==input[i]) changed++
            output[i]=input[i]
        }
        info.patch=encodePatch(new Uint8Array(patch.buffer))
        outputs.loss=(changed*100/count).toFixed(2)
    }
    ctx.putImageData(data,0,0)
    let blob, record=null
    if(reverse || info || originalImageFormat==='png'){
        const png=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))
        if (!png) throw Error('无法生成 PNG')
        const metadata={...originalPngMetadata}
        if(info && !reverse) {
            record={raw:JSON.stringify(info)}
            metadata[key]=record.raw
        }
        blob=await injectPngMetadata(png,metadata)
        if(record && blob===png) throw Error('写入选区失败，已停止保存')
    } else {
        const url=injectExifToDataUrl(canvas.toDataURL('image/jpeg',.95),originalExifData)
        blob=await (await fetch(url)).blob()
    }
    if(reverse){decryptedSteps++;lastStep="decrypt"}
    await display(blob,record,true,outputs)
}

el('ipt').onchange=e=>{
    const files=Array.from(e.target.files)
    e.target.value=''
    acceptFiles(files)
}
// 连续操作固定读标准图，避免预览图上的打码或保留区进入下一层。
async function step(reverse){
    if(!current) return
    if(!reverse && !result && !saved && (mode.value==='all'||regions().length)) return transform(false)
    if(reverse && !pair && saved) return transform(true)
    const input=pair?el('full-img'):img
    const w=input.naturalWidth,h=input.naturalHeight
    const canvas=document.createElement('canvas')
    canvas.width=w;canvas.height=h
    const ctx=canvas.getContext('2d')
    ctx.drawImage(input,0,0)
    const frame=ctx.getImageData(0,0,w,h)
    const dst=new Uint32Array(frame.data.buffer),src=dst.slice()
    const order=gilbert2d(w,h),n=order.length
    const shift=Math.round((Math.sqrt(5)-1)/2*w*h)
    for(let i=0;i<n;i++){
        const a=order[i],b=order[(i+shift)%n]
        if(reverse) dst[a]=src[b]
        else dst[b]=src[a]
    }
    ctx.putImageData(frame,0,0)
    const png=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))
    if(!png) throw Error('生成图片失败')
    if(reverse){decryptedSteps++;lastStep='decrypt'}
    else{encryptedSteps++;lastStep='encrypt'}
    const meta={...originalPngMetadata}
    if(encryptedSteps>decryptedSteps || !reverse) meta[fullKey]='gilbert-v1-'+w+'x'+h
    const blob=await injectPngMetadata(png,meta)
    await display(blob,null,true,null,pair?.standard)
}
el('enc').onclick=()=>run(()=>step(false))
el('dec').onclick=()=>run(()=>step(true))

// 对导出的预览像素执行一次原版逆置换，不读取选区和修复数据。
function renderComparison(){
    if(pair?.loss==null || busy) return
    const w=img.naturalWidth,h=img.naturalHeight
    function copy(id,image){
        const canvas=el(id)
        canvas.width=w; canvas.height=h
        const ctx=canvas.getContext('2d')
        ctx.drawImage(image,0,0)
        return ctx
    }
    const ref=copy('reference',source),ctx=copy('distorted',img)
    const originalPixels=new Uint32Array(ref.getImageData(0,0,w,h).data.buffer)
    const preview=new Uint32Array(ctx.getImageData(0,0,w,h).data.buffer)
    const frame=ctx.createImageData(w,h)
    const output=new Uint32Array(frame.data.buffer)
    const order=gilbert2d(w,h),n=order.length
    const offset=Math.round((Math.sqrt(5)-1)/2*w*h)
    let changed=0
    for(let i=0;i<n;i++){
        const pos=order[i]
        output[pos]=preview[order[(i+offset)%n]]
        if(output[pos]!==originalPixels[pos]) changed++
    }
    ctx.putImageData(frame,0,0)
    el('difference').textContent='与原图相比，'+(changed*100/n).toFixed(2)+'% 的像素发生变化。未使用 PNG 修复数据，也未模拟平台压缩。'
}
const inspect=el('inspect'), peek=el('peek')
let holdTimer, held=false, activePointer=null
function endPeek(){
    clearTimeout(holdTimer)
    activePointer=null
    if(peek.hidden) return
    peek.hidden=true
    peek.width=0
    el('right-title').textContent='预览图'
    for(const id of ['reference','distorted']) el(id).width=0
}
inspect.onpointerdown=e=>{
    if(e.button!==0 || !e.isPrimary || busy) return
    held=false
    activePointer=e.pointerId
    inspect.setPointerCapture(activePointer)
    holdTimer=setTimeout(()=>{
        if(activePointer===null || busy || pair?.loss==null) return
        held=true
        renderComparison()
        const frame=el('distorted')
        peek.width=Math.min(frame.width,Math.ceil(img.width*devicePixelRatio))
        peek.height=Math.min(frame.height,Math.ceil(img.height*devicePixelRatio))
        peek.getContext('2d').drawImage(frame,0,0,peek.width,peek.height)
        peek.hidden=false
        el('right-title').textContent='失真预览'
    },250)
}
for(const name of ['pointerup','pointercancel','lostpointercapture']){
    inspect.addEventListener(name,e=>{if(e.pointerId===activePointer) endPeek()})
}
window.addEventListener('blur',endPeek)
inspect.oncontextmenu=e=>e.preventDefault()
inspect.onclick=e=>{
    if((held && e.detail!==0) || busy || pair?.loss==null) return
    renderComparison()
    el('compare').showModal()
}
const comparison=el('compare')
comparison.addEventListener('click',event=>{
    if(event.target!==comparison) return
    const {left,right,top,bottom}=comparison.getBoundingClientRect()
    if(event.clientX<left || event.clientX>right || event.clientY<top || event.clientY>bottom) comparison.close()
})
el('compare').onclose=()=>{
    for(const id of ['reference','distorted']) el(id).width=0
}
el('re').onclick=()=>openFile(original,true)
function encodePatch(bytes){
    const chunks=[]
    for(let i=0;i<bytes.length;i+=24576)
        chunks.push(btoa(String.fromCharCode(...bytes.subarray(i,i+24576))))
    return chunks.join('')
}
function restorePatch(input,mask,encoded){
    const n=mask.reduce((a,b)=>a+b,0)
    if(typeof encoded!=='string'||encoded.length!==4*Math.ceil(4*n/3)) throw Error('预览图修复数据损坏')
    const raw=atob(encoded)
    if(raw.length!==n*4) throw Error('预览图修复数据不完整')
    const bytes=new Uint8Array(input.buffer)
    let j=0
    for(let i=0;i<mask.length;i++) if(mask[i])
        for(let c=0;c<4;c++) bytes[4*i+c]=raw.charCodeAt(j++)
}
let copyTimer
function copyNotice(message){
    const note=el('copy-note')
    clearTimeout(copyTimer)
    note.textContent=message
    note.hidden=false
    copyTimer=setTimeout(()=>note.hidden=true,3600)
}
async function copyOutput(standard){
    const blob=standard?pair?.standard:current
    if(!blob || busy) return
    const label=standard?'全图混淆图':pair?'预览图':'处理结果'
    const needsFile=!standard && pair && !!saved
    try{
        if(!navigator.clipboard?.write || !window.ClipboardItem) throw Error('clipboard unavailable')
        let png=blob
        if(blob.type!=='image/png'){
            const canvas=document.createElement('canvas')
            canvas.width=img.naturalWidth
            canvas.height=img.naturalHeight
            canvas.getContext('2d').drawImage(img,0,0)
            png=new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('PNG')),'image/png'))
        }
        await navigator.clipboard.write([new ClipboardItem({'image/png':png})])
        copyNotice('已复制'+label+(needsFile?'。粘贴可能丢失修复数据，完整还原请保存 PNG 原文件。':''))
    }catch{
        copyNotice('复制失败，请允许浏览器访问剪贴板，或使用保存按钮。')
    }
}
el('copy-standard').onclick=()=>copyOutput(true)
el('copy-save').onclick=()=>copyOutput(false)
function outputName(standard,blob){
    const name=original.name || '图片'
    const dot=name.lastIndexOf('.')
    const base=dot>0?name.slice(0,dot):name
    const suffix=standard?'标准混淆':pair?'预览':lastStep==='encrypt'?'混淆':'解混淆'
    return base+'_'+suffix+(blob.type==='image/png'?'.png':'.jpg')
}
function saveOutput(standard){
    const blob=standard?pair?.standard:current
    if(!blob || !result) return
    const link=document.createElement('a')
    link.href=URL.createObjectURL(blob)
    link.download=outputName(standard,blob)
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}
el('standard').onclick=()=>saveOutput(true)
el('save').onclick=()=>saveOutput(false)
const settingsKey='tomato.preferences.v1'
const controls=['mode','effect','engine','strength','size','fade']
function remember(){
    try{
        const values=Object.fromEntries(controls.map(id=>[id,el(id).value]))
        values.action=preferredAction
        localStorage.setItem(settingsKey,JSON.stringify(values))
    }catch{hint('浏览器禁止保存设置，本次选择仅在当前页面有效。')}
}
try{
    const prefs=JSON.parse(localStorage.getItem(settingsKey)||'{}')
    for(const id of controls){
        const field=el(id)
        if(typeof prefs[id]==='string' && (!field.options || [...field.options].some(o=>o.value===prefs[id]))) field.value=prefs[id]
    }
    if(['none','encrypt','decrypt'].includes(prefs.action)) el('auto-'+prefs.action).checked=true
}catch{}
let preferredAction=document.querySelector('[name="auto-action"]:checked').value
document.querySelector('.settings-panel').addEventListener('change',remember)
document.querySelector('.auto').addEventListener('change',event=>{preferredAction=event.target.value;remember();refresh();if(el('auto-encrypt').checked) queuePreview()})
el('left-empty').onclick=el('empty-state').onclick=()=>el('ipt').click()
try{document.documentElement.classList.toggle('light',localStorage.getItem('tomato.theme')==='light')}catch{}
el('theme').onclick=()=>{
    const light=document.documentElement.classList.toggle('light')
    try{localStorage.setItem('tomato.theme',light?'light':'dark')}catch{}
}
effect.onchange=()=>{refresh();queuePreview()}
el('strength').oninput=()=>{el('amount').value=el('strength').value;queuePreview()}
mode.onchange=()=>run(async()=>{
    boxes=[];faces=[]
    if(editing() && faceMode()) await detectFaces()
    refresh()
    queuePreview()
})
el('engine').onchange=el('detect').onclick=()=>run(async()=>{await detectFaces();refresh();queuePreview()})
el('fade').oninput=size.oninput=()=>{
    el('percent').value=size.value+'%'
    el('fadeValue').value=el('fade').value+'%'
    queuePreview()
}
el('undo').onclick=()=>{if(boxes.length)boxes.pop();else faces.pop();refresh();queuePreview()}
el('clear').onclick=()=>{faces=[];boxes=[];refresh();queuePreview()}
function point(e) {
    const rect=overlay.getBoundingClientRect()
    const coord=(v,max)=>Math.round(Math.min(1,Math.max(0,v))*max)
    return [coord((e.clientX-rect.left)/rect.width,overlay.width),coord((e.clientY-rect.top)/rect.height,overlay.height)]
}
const viewer=el('viewer'), zoomArea=el('zoom-area'), large=el('large')
function showLarge(target){
    if(busy || viewer.open || !current) return
    const caption=target.closest('figure')?.querySelector('figcaption')
    el('viewer-name').textContent=caption?.textContent || (target===img?el('right-title').textContent:pair?'全图混淆':result?'处理前':'上传原图')
    large.width=target.naturalWidth||target.width
    large.height=target.naturalHeight||target.height
    large.style.setProperty('--image-ratio',large.width/large.height)
    large.getContext('2d').drawImage(target,0,0)
    zoomArea.classList.remove('actual')
    el('zoom-toggle').textContent='原始尺寸'
    viewer.showModal()
}
function toggleZoom(event){
    const rect=large.getBoundingClientRect()
    const scale=Math.min(rect.width/large.width,rect.height/large.height)
    const x=event.target===large?(event.clientX-rect.left-rect.width/2)/scale:0
    const y=event.target===large?(event.clientY-rect.top-rect.height/2)/scale:0
    const actual=zoomArea.classList.toggle('actual')
    el('zoom-toggle').textContent=actual?'适应窗口':'原始尺寸'
    if(actual){
        zoomArea.scrollLeft=(large.width-zoomArea.clientWidth)/2+x
        zoomArea.scrollTop=(large.height-zoomArea.clientHeight)/2+y
    }
}
el('zoom-toggle').onclick=large.onclick=toggleZoom
el('viewer-close').onclick=()=>viewer.close()
zoomArea.onclick=e=>{if(e.target===zoomArea)viewer.close()}
viewer.onclose=()=>{large.width=0;large.height=0}
for(const target of [img,el('full-img'),el('reference'),el('distorted')]){
    target.title='点击查看大图'
    target.onclick=()=>showLarge(target)
}
overlay.title='点击查看大图，拖动框选'
let pressPoint
overlay.onpointerdown=e=>{
    if(!e.isPrimary || e.button || boxes.length>=100) return
    overlay.setPointerCapture(e.pointerId)
    pressPoint=[e.clientX,e.clientY]
    start=point(e)
}
overlay.onpointermove=e=>{
    if(!start || !e.isPrimary) return
    if(!draft && Math.hypot(e.clientX-pressPoint[0],e.clientY-pressPoint[1])<5) return
    const [x,y]=point(e)
    draft=[start,[x,start[1]],[x,y],[start[0],y]]
    refresh()
}
overlay.onpointerup=e=>{
    if(!start || !e.isPrimary) return
    overlay.onpointermove(e)
    if(!draft){start=null;showLarge(img);return}
    if(draft[2].every((n,i)=>n!==start[i])) boxes.push(draft)
    start=draft=null
    refresh();queuePreview()
}
overlay.onpointercancel=()=>{start=draft=null;refresh()}
refresh()

let yoloSession, faceSource=''
async function loadYolo(){
    if(!window.ort) {
        const script=document.createElement('script')
        if(el('embeddedYolo')){
            script.textContent=el('embeddedYolo').textContent
            document.head.append(script)
        } else await new Promise((resolve,reject)=>{
            script.onload=resolve
            script.onerror=reject
            script.src='assets/yolo-data.js'
            document.head.append(script)
        })
    }
    async function decode(s){
        const raw=atob(s), bytes=new Uint8Array(raw.length)
        for(let i=0;i<raw.length;i++) bytes[i]=raw.charCodeAt(i)
        const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
        return new Uint8Array(await new Response(stream).arrayBuffer())
    }
    const wasm=URL.createObjectURL(new Blob([await decode(window.yoloruntime)],{type:'application/wasm'}))
    ort.env.wasm.numThreads=1
    ort.env.wasm.wasmPaths={'ort-wasm-simd.wasm':wasm}
    try {
        return await ort.InferenceSession.create(await decode(window.yoloweights),{executionProviders:['wasm']})
    } finally {URL.revokeObjectURL(wasm)}
}

async function yoloFaces(){
    hint('正在使用 YOLOv8n 本地检测人脸…')
    await new Promise(resolve=>setTimeout(resolve,30))
    const session=yoloSession ??= await loadYolo()
    const w=img.naturalWidth,h=img.naturalHeight,n=640,area=n*n
    const scale=n/Math.max(w,h),dx=(n-w*scale)/2,dy=(n-h*scale)/2
    const canvas=document.createElement('canvas')
    canvas.width=canvas.height=n
    const ctx=canvas.getContext('2d')
    ctx.fillStyle='#727272'
    ctx.fillRect(0,0,n,n)
    ctx.drawImage(source,dx,dy,w*scale,h*scale)
    const rgba=ctx.getImageData(0,0,n,n).data, data=new Float32Array(area*3)
    for(let i=0;i<area;i++) for(let c=0;c<3;c++) data[c*area+i]=rgba[i*4+c]/255
    const outputs=await session.run({images:new ort.Tensor('float32',data,[1,3,n,n])})
    const {data:a,dims}=outputs[session.outputNames[0]],k=dims[2], candidates=[]
    for(let i=0;i<k;i++){
        if(a[4*k+i]<.35) continue
        const x=(a[i]-dx)/scale,y=(a[i+k]-dy)/scale,bw=a[i+2*k]/scale,bh=a[i+3*k]/scale
        if(x>=0 && x<w && y>=0 && y<h && bw>0 && bh>0)
            candidates.push({x,y,bw,bh,score:a[i+4*k]})
    }
    const kept=[]
    for(const box of candidates.sort((a,b)=>b.score-a.score)){
        if(kept.some(other=>{
            const overlap=(a,b,u,v)=>Math.max(0,Math.min(a+u/2,b+v/2)-Math.max(a-u/2,b-v/2))
            const area=overlap(box.x,other.x,box.bw,other.bw)*overlap(box.y,other.y,box.bh,other.bh)
            return area>.45*(box.bw*box.bh+other.bw*other.bh-area)
        })) continue
        kept.push(box)
        if(kept.length===10) break
    }
    // 检测框只提供位置，用收窄的下颌和较宽的额头近似脸型。
    const shape=[[-.36,-.51],[.36,-.51],[.48,-.36],[.48,.06],[.4,.27],[.2,.46],[.08,.51],[-.08,.51],[-.2,.46],[-.4,.27],[-.48,.06],[-.48,-.36]]
    return kept.map(({x,y,bw,bh})=>shape.map(([u,v])=>[Math.round(x+bw*u),Math.round(y+bh*v)]))
}

function selection(w,h){
    const info={v:1,w,h,outside:mode.value==='outside',polys:regions()}
    if(faceMode() && faces.length){
        info.v=3
        info.faceScale=Number(size.value)
        info.fade=Number(el('fade').value)
    }
    return info
}

// 按小方块到轮廓的有符号距离调整混淆密度。固定散列让解混淆重建同一选区。
function mosaicEdge(mask,points,w,h,fade,version,block){
    if(!Number.isInteger(fade)||fade<10||fade>55) throw Error('过渡参数无效')
    const xs=points.map(p=>p[0]),ys=points.map(p=>p[1])
    const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys)
    const span=Math.min(right-left,bottom-top)
    const base=Math.max(2,Math.round(span/46))
    const width=Math.max(base*3,span*fade/100)
    const legacy=version===2
    const step=block || (legacy?base:4*Math.max(1,Math.round(base/2)))
    const yEnd=Math.min(h,bottom+width),xEnd=Math.min(w,right+width)
    const origin=v=>Math.max(0,legacy?Math.floor(v-width):Math.floor((v-width)/step)*step)
    for(let y=origin(top);y<yEnd;y+=step)
        for(let x=origin(left);x<xEnd;x+=step) paint(x,y,step)

    function random(x,y,salt){
        let seed=Math.imul(x+1,73856093)^Math.imul(y+1,19349663)^salt
        seed=Math.imul(seed^(seed>>>16),0x7feb352d)
        seed=Math.imul(seed^(seed>>>15),0x846ca68b)
        return (seed>>>0)/4294967296
    }
    // 只在混淆模式递归切分方块，用坐标和块宽保证解混淆时复现。
    function paint(x,y,tile){
        if(x>=w || y>=h) return
        if(!legacy && !block && tile>step/4 && random(x,y,Math.imul(tile,0x9e3779b1))<(tile===step ? .68 : .44)){
            const half=tile/2
            paint(x,y,half);paint(x+half,y,half)
            paint(x,y+half,half);paint(x+half,y+half,half)
            return
        }
            const cx=x+tile/2,cy=y+tile/2
            let inside=false,dist2=Infinity,[u,v]=points.at(-1)
            for(const [a,b] of points){
                const dx=a-u,dy=b-v
                if((v>cy)!==(b>cy) && cx<u+(cy-v)*dx/dy) inside=!inside
                const t=Math.max(0,Math.min(1,((cx-u)*dx+(cy-v)*dy)/(dx*dx+dy*dy||1)))
                dist2=Math.min(dist2,(cx-u-t*dx)**2+(cy-v-t*dy)**2)
                u=a;v=b
            }
            const t=Math.max(0,Math.min(1,.5+(inside?1:-1)*Math.sqrt(dist2)/width))
            if(random(x,y,0)>=t*t*(3-2*t)) return
            for(let row=y;row<Math.min(h,y+tile);row++)
                mask.fill(1,row*w+x,row*w+Math.min(w,x+tile))
    }
}

function featherMask(info,w,h){
    const canvas=document.createElement('canvas')
    canvas.width=w; canvas.height=h
    const ctx=canvas.getContext('2d')
    ctx.fillStyle='#fff'
    for(const poly of info.polys){
        const xs=poly.map(p=>p[0]),ys=poly.map(p=>p[1])
        const span=Math.min(Math.max(...xs)-Math.min(...xs),Math.max(...ys)-Math.min(...ys))
        ctx.filter=poly.length===4?'none':'blur('+Math.max(1,span*info.fade/500)+'px)'
        ctx.beginPath()
        for(const point of poly) ctx.lineTo(...point)
        ctx.closePath()
        ctx.fill()
    }
    return ctx.getImageData(0,0,w,h).data
}

function markRadius(w,h){
    return Math.max(2,Math.round(Math.min(w,h)*Number(el('strength').value)/2000))
}

async function applyMark(){
    const w=img.naturalWidth,h=img.naturalHeight
    const info=mode.value==='all'?null:selection(w,h)
    if(info && !info.polys.length) throw Error('请先检测人脸或手动框选')
    const radius=markRadius(w,h)
    const soft=info && effect.value==='blur' && info.outside && faces.length
    const mask=info && !soft && maskFor(info,w,h,radius)
    if(mask && !mask.includes(1)) throw Error('请调整选区范围')
    const canvas=document.createElement('canvas')
    canvas.width=w;canvas.height=h
    const ctx=canvas.getContext('2d')
    ctx.drawImage(source,0,0)
    const originalPixels=ctx.getImageData(0,0,w,h)
    const data=ctx.getImageData(0,0,w,h)
    const rgba=data.data
    if(effect.value==='pixel'){
        for(let y=0;y<h;y+=radius) for(let x=0;x<w;x+=radius){
            const endX=Math.min(w,x+radius),endY=Math.min(h,y+radius)
            const sums=[0,0,0,0]
            for(let j=y;j<endY;j++) for(let i=x;i<endX;i++){
                const k=4*(j*w+i)
                for(let c=0;c<4;c++) sums[c]+=rgba[k+c]
            }
            const color=new Uint8ClampedArray(sums.map(v=>v/((endX-x)*(endY-y))))
            const value=new Uint32Array(color.buffer)[0]
            const pixels=new Uint32Array(rgba.buffer)
            for(let j=y;j<endY;j++) pixels.fill(value,j*w+x,j*w+endX)
        }
    }else{
        if(!('filter' in ctx)) throw Error('浏览器不支持高斯模糊，请使用新版 Chrome')
        const sigma=radius/2*1.8
        const pad=Math.ceil(sigma*4)
        const padded=document.createElement('canvas')
        padded.width=w+2*pad;padded.height=h+2*pad
        const edge=padded.getContext('2d')
        // 扩展边缘，避免高斯模糊使图片四周变透明。
        for(const [sx,sw,dx,dw] of [[0,1,0,pad],[0,w,pad,w],[w-1,1,w+pad,pad]])
            for(const [sy,sh,dy,dh] of [[0,1,0,pad],[0,h,pad,h],[h-1,1,h+pad,pad]])
                edge.drawImage(source,sx,sy,sw,sh,dx,dy,dw,dh)
        ctx.clearRect(0,0,w,h)
        ctx.filter='blur('+sigma+'px)'
        ctx.drawImage(padded,-pad,-pad)
        rgba.set(ctx.getImageData(0,0,w,h).data)
    }
    if(soft){
        const alpha=featherMask(info,w,h)
        const src=originalPixels.data
        for(let i=0;i<rgba.length;i+=4){
            const weight=alpha[i+3]/255
            if(!weight) continue
            for(let c=i;c<i+4;c++) rgba[c]+=weight*(src[c]-rgba[c])
        }
    }else if(mask){
        const src=new Uint32Array(originalPixels.data.buffer),dst=new Uint32Array(rgba.buffer)
        for(let i=0;i<mask.length;i++) if(Boolean(mask[i])===info.outside) dst[i]=src[i]
    }
    ctx.putImageData(data,0,0)
    const png=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))
    if(!png) throw Error('打码图片生成失败')
    return png
}
