import { gsap } from 'gsap'

// Isolated design fixture. No app imports, API calls or operational actions.
const paths: Record<string, string> = {
  bot:'M8 3h8M12 3V1M5 8h14v12H5zM2 12v5M22 12v5M9 12v2M15 12v2M9 17h6',
  monitor:'M3 4h18v13H3zM8 21h8M12 17v4M10 8l5 3-5 3z',
  box:'m12 3 9 5v9l-9 5-9-5V8zM3 8l9 5 9-5M12 13v9M7 5l9 5',
  calendar:'M4 5h16v16H4zM8 3v4M16 3v4M4 10h16M8 14h2M14 14h2M8 17h2',
  clipboard:'M8 4H5v17h14V4h-3M8 2h8v5H8zM8 13l3 3 5-6',
  pin:'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  route:'M7 5h10a4 4 0 0 1 0 8H7a4 4 0 0 0 0 8h10M7 5a2 2 0 1 1-4 0 2 2 0 0 1 4 0M21 21a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  history:'M3 4v6h6M3 10a9 9 0 1 1 1 8M12 7v6l4 2',
  chart:'M4 3v18h17M8 16v-4M13 16V7M18 16v-7',
  logout:'M9 4H4v16h5M12 12h9M17 8l4 4-4 4',
  bell:'M6 9a6 6 0 0 1 12 0v6l2 3H4l2-3ZM10 21h4',
  plus:'M12 5v14M5 12h14', search:'m21 21-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  sort:'M7 4v16M3 16l4 4 4-4M14 5h7M14 10h5M14 15h3',
  info:'M12 11v6M12 7h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
  pointer:'m5 3 14 9-7 1-3 7zM14 15l4 5',
  shield:'m12 2 8 4v6c0 6-8 10-8 10S4 18 4 12V6zM8 12l3 3 5-6',
  check:'m5 12 4 4L19 6', close:'m6 6 12 12M6 18 18 6',
  clock:'M12 7v5l4 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
  arrow:'M4 12h16M15 7l5 5-5 5', alert:'m12 3 10 18H2zM12 9v5M12 17h.01',
  vote:'M4 4h16v16H4zM8 12l3 3 5-6', layers:'m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5',
}
const icon = (name: string) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name] ?? paths.route}"/></svg>`
document.querySelectorAll<HTMLElement>('[data-icon]').forEach(el => { el.innerHTML = icon(el.dataset.icon!) })
const get = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!
type Route = { id: number; name: string; area: string; stops: string[]; status: 'pass' | 'fail' | 'draft' | 'pending'; retired?: number[]; vote?: boolean }
const routes: Route[] = [
  { id:1, name:'test 3h45', area:'Betea', stops:['Sảnh Betea','Khu triển lãm','Thư viện','Phòng thực hành','Điểm kết thúc'], status:'pending', retired:[3] },
  { id:2, name:'Test BETA', area:'Betea', stops:['Sảnh Betea','Không gian học tập','Phòng trải nghiệm','Điểm kết thúc'], status:'pending', retired:[2], vote:true },
  { id:3, name:'test Betea 2h30', area:'Betea', stops:['Sảnh Betea','Khu triển lãm','Thư viện','Phòng thực hành','Điểm kết thúc'], status:'pending', retired:[3] },
  { id:4, name:'TEST WF-A', area:'Tầng 6', stops:['Sảnh tầng 6','Phòng thực hành'], status:'fail', retired:[1] },
  { id:5, name:'TEST WF-A2', area:'Tầng 6', stops:['Sảnh tầng 6','Phòng thực hành'], status:'pass' },
  { id:6, name:'TEST WF-A3 (nháp)', area:'Tầng 6', stops:['Sảnh tầng 6','Phòng thực hành'], status:'draft' },
  { id:7, name:'TEST WF-A4 (tuyến dài)', area:'Tầng 6', stops:['Sảnh tầng 6','Khu tự học','Thư viện','Phòng thực hành','Phòng hội thảo','Điểm kết thúc'], status:'fail' },
  { id:8, name:'Tuyến test nghiệp vụ mới', area:'Tầng 6', stops:['Sảnh tầng 6','Phòng hội thảo'], status:'pass' },
  { id:9, name:'Tuyến Test Thử trên robot thiệt', area:'Tầng 6', stops:['Sảnh tầng 6','Phòng thực hành'], status:'pass' },
  { id:10, name:'Tuyến test thuyết minh', area:'Tầng 6', stops:['Sảnh tầng 6','Khu triển lãm'], status:'pass' },
]
let filter = 'all'
let active = true
let robotAvailable = false
let poiStyle = 'metro'
document.body.dataset.poiStyle = poiStyle
const motion = gsap.matchMedia()
let reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches
motion.add({ reduce:'(prefers-reduced-motion: reduce)', normal:'(prefers-reduced-motion: no-preference)' }, context => {
  reduceMotion = Boolean(context.conditions?.reduce)
  if (reduceMotion) gsap.killTweensOf('.route-card, .poi, .rail-trace, .path-fill, .stat, .toast')
})
const group = (route: Route) => route.status !== 'pass' || route.retired?.length ? 'issues' : robotAvailable ? 'ready' : 'waiting'
const groupLabel: Record<string,string> = { ready:'Đủ điều kiện lập lịch', waiting:'Chờ robot', issues:'Cần xử lý' }
const groupIcon: Record<string,string> = { ready:'check', waiting:'bot', issues:'alert' }
const statusLabel: Record<Route['status'],string> = { pass:'Đã chạy thử đạt', fail:'Chạy thử không đạt', draft:'Chưa gửi chạy thử', pending:'Chờ chạy thử' }
const rank: Record<string,number> = { ready:0, waiting:1, issues:2 }
const dialog = get<HTMLDialogElement>('#details')
let lastTrigger: HTMLElement | null = null

function poiTimeline(route: Route) {
  const count = route.stops.length
  const coords = route.stops.map((_, index) => ({ x:5+90*index/(count-1), y:poiStyle==='constellation' ? [40,20,53,25,46,30][index%6] : index%2===0 ? 42 : 24 }))
  const path = coords.map((point,index) => {
    if (!index) return `M${point.x*4} ${point.y}`
    const previous = coords[index-1]
    const middle = (previous.x+point.x)*2
    return poiStyle==='constellation' ? `L${point.x*4} ${point.y}` : `C${middle} ${previous.y} ${middle} ${point.y} ${point.x*4} ${point.y}`
  }).join(' ')
  const shortName = (name:string) => name.replace('Sảnh tầng 6','Sảnh tầng 6').replace('Phòng ','').replace('Không gian ','').replace('Điểm kết thúc','Kết thúc').replace('Khu ','')
  return `<div class="timeline" role="group" aria-label="Các điểm dừng của ${route.name}"><svg class="route-art" viewBox="0 0 400 100" preserveAspectRatio="none" aria-hidden="true"><path class="rail-base" d="${path}"/><path class="rail-trace" d="${path}" pathLength="1"/></svg>${route.stops.map((name,index) => `<span class="poi-wrap" style="--poi-x:${coords[index].x}%;--poi-y:${coords[index].y}%"><button class="poi ${route.retired?.includes(index) ? 'retired' : ''}" data-poi="${route.id}:${index}" aria-label="Điểm ${index+1}: ${name}${route.retired?.includes(index) ? ', ngừng dùng' : ''}" aria-haspopup="dialog"><span class="poi-mark">${String(index+1).padStart(2,'0')}</span><span class="poi-name">${shortName(name)}</span></button><span class="tooltip" aria-hidden="true">${name}${route.retired?.includes(index) ? ' · Ngừng dùng' : ''}</span></span>`).join('')}</div>`
}

function bindPoiButtons(root: HTMLElement) {
  root.querySelectorAll<HTMLButtonElement>('[data-poi]').forEach(button => {
    button.onclick = () => { const [id,index] = button.dataset.poi!.split(':').map(Number); openDetail(routes.find(route=>route.id===id)!,button,index) }
    button.onpointerenter = () => { if (!reduceMotion) gsap.to(button,{y:-3,scale:1.08,duration:.2,ease:'power2.out',overwrite:true}) }
    button.onpointerleave = () => { if (!reduceMotion) gsap.to(button,{y:0,scale:1,duration:.2,ease:'power2.out',overwrite:true}) }
  })
}

function renderPoiSample() {
  get('#poi-sample').innerHTML = poiTimeline(routes[6])
  const descriptions: Record<string,string> = {
    metro:'Đường nối uốn nhẹ giữa các trạm. Hover để nổi điểm và xem tên POI. Đẹp nhất khi có 4 đến 6 điểm dừng.',
    tickets:'Mỗi điểm là một tấm vé có số và tên. Vuốt ngang để khám phá tuyến dài, hover để nhấc vé lên.',
    constellation:'Các điểm đặt lệch nhịp, nối bằng nét đứt. Hình vuông bo góc tạo cảm giác như một bản đồ khám phá.',
  }
  get('#style-title').textContent = {metro:'Metro flow',tickets:'Journey tickets',constellation:'Constellation'}[poiStyle]!
  get('#style-description').textContent = descriptions[poiStyle]
  bindPoiButtons(get('#poi-sample'))
}

function animateCards() {
  if (reduceMotion) return
  gsap.fromTo('.route-card', { autoAlpha:0, y:10 }, { autoAlpha:1, y:0, duration:.23, stagger:{amount:.07}, ease:'power2.out', clearProps:'all' })
  gsap.fromTo('.rail-trace', { strokeDashoffset:1 }, { strokeDashoffset:0, duration:.3, ease:'power2.out' })
}
function renderSummary() {
  const counts = { all:active ? routes.length : 0, ready:0, waiting:0, issues:0 }
  if (active) routes.forEach(route => { counts[group(route) as 'ready'|'waiting'|'issues']++ })
  const labels = [['all','Tổng số tuyến','route','Đang sử dụng'],['ready','Đủ điều kiện lập lịch','check','Đã qua các điều kiện'],['waiting','Chờ robot sẵn sàng','bot','Tuyến đã chạy thử đạt'],['issues','Cần xử lý','alert','POI hoặc chạy thử']]
  get('#summary').innerHTML = labels.map(([key,label,symbol,note]) => `<button class="stat" data-filter="${key}" aria-pressed="${filter===key}"><span class="stat-label"><span class="stat-dot"></span>${label}</span><span class="stat-icon">${icon(symbol)}</span><span class="stat-number">${counts[key as keyof typeof counts].toString().padStart(2,'0')}</span><span class="stat-note">${note}</span></button>`).join('')
  get('#summary').querySelectorAll<HTMLButtonElement>('button').forEach(button => button.onclick = () => { filter = button.dataset.filter!; render() })
}
function render() {
  gsap.killTweensOf('.route-card, .rail-trace, .path-fill, .poi')
  renderSummary()
  const search = get<HTMLInputElement>('#search').value.trim().toLocaleLowerCase('vi')
  const area = get<HTMLSelectElement>('#area').value
  const sort = get<HTMLSelectElement>('#sort').value
  const list = (active ? routes : []).filter(route => (filter==='all' || group(route)===filter) && (area==='all' || route.area===area) && `${route.name} ${route.stops.join(' ')}`.toLocaleLowerCase('vi').includes(search))
  list.sort((a,b) => sort==='name' ? a.name.localeCompare(b.name,'vi') : sort==='stops-desc' ? b.stops.length-a.stops.length : sort==='stops-asc' ? a.stops.length-b.stops.length : rank[group(a)]-rank[group(b)] || a.id-b.id)
  get('#result').innerHTML = `<b>${list.length}</b> tuyến${filter!=='all' ? ` · ${filter==='ready' ? 'Đủ điều kiện lập lịch' : filter==='waiting' ? 'Chờ robot' : 'Cần xử lý'}` : ' trong danh mục'}`
  get('#reset').hidden = !search && area==='all' && filter==='all'
  get('#footer-count').textContent = `${list.length} / ${active ? 10 : 0} tuyến`
  get('#cards').innerHTML = list.length ? list.map(route => {
    const category = group(route)
    const reason = route.retired?.length ? `${route.retired.length} POI ngừng dùng` : category==='waiting' ? 'Chưa có robot sẵn sàng' : category==='ready' ? 'Có thể chuyển sang lập lịch' : route.status==='draft' ? 'Cần gửi kiểm chứng' : 'Cần kiểm chứng lộ trình'
    return `<article class="route-card" data-route="${route.id}"><div class="card-top"><span class="route-code">TUYẾN ${String(route.id).padStart(2,'0')}</span><span class="badge ${category}">${icon(groupIcon[category])}${groupLabel[category]}</span></div><h2><button class="route-title" data-detail="${route.id}">${route.name}</button></h2><p class="meta">${icon('layers')}${route.area}<span class="sep">·</span>${route.stops.length} điểm dừng</p>${poiTimeline(route)}<div class="path-labels"><span>Điểm đầu</span>${route.vote ? `<span class="vote">${icon('vote')}Học sinh chọn điểm tiếp theo</span>` : ''}<span>Điểm cuối</span></div><p class="card-status ${route.status==='pass' ? 'pass' : route.status==='fail' ? 'fail' : ''}">${icon(route.status==='pass' ? 'check' : route.status==='fail' ? 'close' : 'clock')}${statusLabel[route.status]}</p><div class="card-footer"><span>${reason}</span><button data-detail="${route.id}">Xem tuyến ${icon('arrow')}</button></div></article>`
  }).join('') : `<div class="empty">${icon(filter==='ready' ? 'bot' : 'search')}<h2>${!active ? 'Chưa có tuyến ngừng sử dụng' : filter==='ready' && !robotAvailable ? 'Chưa có tuyến đủ điều kiện lập lịch' : 'Không tìm thấy tuyến phù hợp'}</h2><p>${filter==='ready' && !robotAvailable && active ? 'Có 4 tuyến đã chạy thử đạt, đang chờ robot sẵn sàng.<br>Bật giả lập ở thanh trên để thử trạng thái đủ điều kiện.' : 'Thử đổi từ khóa hoặc điều chỉnh bộ lọc để xem các tuyến khác.'}</p><button class="btn" id="empty-reset">${!active ? 'Xem tuyến đang sử dụng' : 'Xem tất cả tuyến'}</button></div>`
  bindPoiButtons(get('#cards'))
  get('#cards').querySelectorAll<HTMLButtonElement>('[data-detail]').forEach(button => button.onclick = () => openDetail(routes.find(route=>route.id===Number(button.dataset.detail))!,button))
  const reset = document.querySelector<HTMLButtonElement>('#empty-reset')
  if (reset) reset.onclick = () => { setActive(true); resetFilters() }
  animateCards()
}
function openDetail(route: Route, trigger: HTMLElement, index?: number) {
  lastTrigger = trigger
  const category = group(route)
  const retired = index!==undefined && route.retired?.includes(index)
  get('#dialog-content').innerHTML = index!==undefined
    ? `<span class="dialog-icon">${icon('pin')}</span><p class="eyebrow">ĐIỂM DỪNG ${index+1} / ${route.stops.length}</p><h2 id="dialog-title">${route.stops[index]}</h2><span class="badge ${retired ? 'issues' : 'ready'}">${icon(retired ? 'alert' : 'check')}${retired ? 'POI ngừng dùng' : 'POI đang dùng'}</span><p>Thuộc tuyến <b>${route.name}</b> · ${route.area}.</p><p>${retired ? 'Điểm này cần được thay thế hoặc xử lý trước khi tuyến nhận Tour mới.' : 'Điểm dừng được hiển thị theo thứ tự trong lộ trình.'}</p><p>Tên POI trong bản xem trước là dữ liệu minh họa.</p>`
    : `<span class="dialog-icon">${icon('route')}</span><p class="eyebrow">CHI TIẾT TUYẾN</p><h2 id="dialog-title">${route.name}</h2><span class="badge ${category}">${icon(groupIcon[category])}${groupLabel[category]}</span><div class="checklist"><span>${icon(route.retired?.length ? 'alert' : 'check')}${route.retired?.length ? `${route.retired.length} POI ngừng dùng` : 'Không có POI ngừng dùng'}</span><span>${icon(route.status==='pass' ? 'check' : 'clock')}${statusLabel[route.status]}</span><span>${icon(robotAvailable ? 'check' : 'bot')}${robotAvailable ? 'Robot sẵn sàng (giả lập)' : 'Chưa có robot sẵn sàng'}</span></div><p>Đây là phần xem thử thiết kế. Khi áp dụng, trạng thái sẽ dùng dữ liệu kiểm tra từ máy chủ; ca, robot và điều kiện bắt đầu Tour được kiểm tra riêng.</p>`
  dialog.showModal()
  if (!reduceMotion) gsap.fromTo(dialog,{autoAlpha:0,y:10},{autoAlpha:1,y:0,duration:.2,ease:'power2.out',clearProps:'all'})
}
function setActive(value: boolean) {
  active = value
  document.querySelectorAll<HTMLButtonElement>('[data-active]').forEach(button=>button.setAttribute('aria-pressed',String((button.dataset.active==='true')===active)))
}
function resetFilters() { filter='all';get<HTMLInputElement>('#search').value='';get<HTMLSelectElement>('#area').value='all';render() }
get<HTMLInputElement>('#search').oninput = render
get<HTMLSelectElement>('#area').onchange = render
get<HTMLSelectElement>('#sort').onchange = render
get<HTMLInputElement>('#simulate').onchange = event => { robotAvailable=(event.target as HTMLInputElement).checked;render() }
get('#reset').onclick = resetFilters
document.querySelectorAll<HTMLButtonElement>('[data-style]').forEach(button => button.onclick = () => {
  gsap.killTweensOf('.poi, .rail-trace')
  poiStyle = button.dataset.style!
  document.body.dataset.poiStyle = poiStyle
  document.querySelectorAll<HTMLButtonElement>('[data-style]').forEach(option => option.setAttribute('aria-pressed',String(option===button)))
  renderPoiSample()
  render()
})
document.querySelectorAll<HTMLButtonElement>('[data-active]').forEach(button=>button.onclick=()=>{setActive(button.dataset.active==='true');render()})
get('.dialog-close').onclick = () => dialog.close()
dialog.addEventListener('close',()=>{lastTrigger?.focus()})
dialog.addEventListener('click',event=>{if(event.target===dialog){const rect=dialog.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)dialog.close()}})
get('#create').onclick = () => {
  const toast=get('#toast');toast.textContent='Bản xem trước giao diện, thao tác tạo tuyến sẽ mở biểu mẫu hiện có.'
  gsap.killTweensOf(toast)
  gsap.set(toast,{autoAlpha:1})
  gsap.to(toast,{autoAlpha:0,delay:3,duration:reduceMotion?0:.2})
}
document.addEventListener('keydown',event=>{if(event.key==='/'&&!dialog.open&&!(event.target instanceof HTMLInputElement||event.target instanceof HTMLSelectElement)){event.preventDefault();get<HTMLInputElement>('#search').focus()}})
window.addEventListener('pagehide',()=>{motion.revert();gsap.killTweensOf('.route-card, .poi, .rail-trace, .path-fill, .toast, dialog')})
renderPoiSample()
render()
