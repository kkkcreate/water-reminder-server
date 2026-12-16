function platformDownloads(latest,refresh){
 const platform=downloadPlatform(),downloads=latest?.downloads||{};
 const order=platform==='macos'?['macos','windows']:['windows','macos'];
 const detected={windows:'已识别 Windows，推荐下载 Windows 版。',macos:'可在苹果菜单的「关于本机」中查看芯片型号。',other:'请选择电脑对应的版本，手机和平板可继续使用网页版。'};
 const missing=latest&&platform!=='other'&&!downloads[platform];
 const hint=missing?`${platform==='macos'?'Mac':'Windows'} 版暂未发布，可继续使用网页版。`:detected[platform];
 return `<section class="platform-downloads" aria-label="选择操作系统"><div class="download-intro"><div><h3>选择操作系统</h3><p class="muted">${hint}</p></div>${refresh}</div><div class="download-platform-row">${order.map(os=>{
  const asset=downloads[os],recommended=os===platform&&!!asset?.url,name=os==='windows'?'Windows':'macOS';
  const icon=os==='windows'?'<path d="M3 5l8-1v7H3zm10-1l8-1v8h-8zM3 13h8v7l-8-1zm10 0h8v8l-8-1z"/>':'<path d="M17.1 12.5c0-2 1.6-3 1.7-3.1-1-1.5-2.6-1.7-3.2-1.7-1.4-.2-2.7.8-3.4.8-.7 0-1.8-.8-3-.7-1.6 0-3.1.9-3.9 2.3-1.6 2.8-.4 6.9 1.1 9.2.8 1.1 1.6 2.3 2.8 2.2 1.1 0 1.5-.7 2.9-.7s1.8.7 3 .7 2-1.1 2.7-2.2c.9-1.3 1.3-2.5 1.3-2.6-.1 0-2-1-2-3.2zM14.8 6.2c.6-.8 1.1-1.9 1-3-.9 0-2 .6-2.7 1.4-.6.7-1.2 1.8-1 2.9 1 .1 2-.5 2.7-1.3z"/>';
  const published=asset?.publishedAt&&Number.isFinite(Date.parse(asset.publishedAt))?new Date(asset.publishedAt).toLocaleDateString('zh-CN'):'';
  const unavailable=asset?.invalid?'安装包来源无效':releaseState.busy&&!latest?'正在获取版本…':latest?'暂未发布':'暂不可用';
  return `<article class="platform-download ${recommended?'recommended':''}" data-platform="${os}">
   <div class="platform-title"><span class="platform-mark"><svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg></span><h3>${name}</h3>${recommended?`<span class="download-recommendation">${os==='macos'?'arm64':'适合此设备'}</span>`:''}</div>
   <p class="platform-requirements">${os==='windows'?'Windows 10 / 11 · x64':'macOS 12 及以上 · 仅支持 Apple 芯片'}</p>
   <div class="platform-version">${asset?.url?`<strong>v${esc(asset.version)}</strong><span>${published?published+' 发布':''}</span>`:''}</div>
   ${asset?.url?`<a class="${recommended?'primary':'secondary'} release-link" href="${esc(asset.url)}" rel="noopener noreferrer">${uiIcon('download')}下载 ${name} 版</a>
    <p class="download-detail">${os==='windows'?'MSI 安装包':'DMG 安装包'} · ${fileSize(asset.size)}${os==='macos'?'<a href="#mac-install-guide">首次安装指南</a>':''}</p>`:
    `<button class="secondary" disabled>${unavailable}</button><p class="download-detail">${latest&&!asset?'安装包发布后即可下载':'请刷新版本后重试'}</p>`}
  </article>`;
 }).join('')}</div></section>${downloads.macos?.url?macInstallGuide():''}`;
}

function macInstallGuide(){
 return `<section class="card mac-install" id="mac-install-guide" tabindex="-1" aria-labelledby="mac-install-title">
  <div class="card-heading">
   <h3 id="mac-install-title">Mac 版首次安装指南</h3>
   <a href="https://support.apple.com/zh-cn/102445" target="_blank" rel="noopener noreferrer">Apple 官方说明${uiIcon('arrow')}</a>
  </div>
  <ol role="list">
   <li><h4>安装并打开轻饮</h4>
    <p>打开 DMG，将「轻饮」拖入「应用程序」。推出磁盘映像，再从「应用程序」双击打开轻饮。</p></li>
   <li><h4>如果提示无法验证开发者</h4>
    <p>Mac 版尚未经过 Apple 公证。若提示「Apple 无法验证」，请关闭提示，前往<strong>「系统设置」</strong>→<strong>「隐私与安全性」</strong>。</p></li>
   <li><h4>允许打开轻饮</h4>
    <p>向下滚动到「安全性」，找到「轻饮」，点<strong>「仍要打开」</strong>。按提示验证身份，再点<strong>「打开」</strong>。</p></li>
  </ol>
  <p class="mac-safety">仅在确认安装包来自本站且未被修改时继续。若系统提示应用已损坏或含有恶意软件，请勿打开。</p>
  <details>
   <summary>找不到「仍要打开」？</summary>
   <p>再从「应用程序」双击一次「轻饮」，并在 1 小时内返回设置查看。macOS 12 请前往「系统偏好设置」→「安全性与隐私」→「通用」。</p>
  </details>
 </section>`;
}
