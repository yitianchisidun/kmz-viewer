using System;
using System.Drawing;
using System.Net;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("KMZ 航线查看器")]
[assembly: AssemblyProduct("KMZ 航线查看器")]
[assembly: AssemblyVersion("1.34.0.0")]
internal static class Program {
    internal static readonly string DataPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "KMZViewer");
    internal static byte[] ReadResource(string file) {
        using (var source = Assembly.GetExecutingAssembly().GetManifestResourceStream(file))
        using (var bytes = new MemoryStream()) {
            source.CopyTo(bytes);
            return bytes.ToArray();
        }
    }
    [STAThread]
    static void Main(string[] args) {
        try {
            AppDomain.CurrentDomain.AssemblyResolve += (sender, e) => {
                var key = new AssemblyName(e.Name).Name;
                return key == "Microsoft.Web.WebView2.Core" || key == "Microsoft.Web.WebView2.WinForms"
                    ? Assembly.Load(ReadResource(key + ".dll")) : null;
            };
            ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new Viewer(args.FirstOrDefault()));
        } catch (Exception ex) { Fail(ex); }
    }
    internal static void Fail(Exception ex) {
#if TEST
        File.WriteAllText("build/error.txt", ex.ToString());
#else
        MessageBox.Show("请确认已安装 Microsoft Edge WebView2 运行时，并且可写入本地应用数据目录。\n\n" + ex.Message, "KMZ 航线查看器启动失败", MessageBoxButtons.OK, MessageBoxIcon.Error);
#endif
    }
}
internal class Viewer : Form {
    readonly WebView2 view = new WebView2();
    readonly string path;
    bool mapFull;
    Rectangle previousBounds;
    FormWindowState previousState;
    void FullMap(bool enable) {
        if (mapFull == enable) return;
        mapFull = enable;
        if (enable) {
            var screen = Screen.FromHandle(Handle);
            previousState = WindowState;
            previousBounds = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
            WindowState = FormWindowState.Normal;
            FormBorderStyle = FormBorderStyle.None;
            Bounds = screen.Bounds;
        } else {
            FormBorderStyle = FormBorderStyle.Sizable;
            Bounds = previousBounds;
            WindowState = previousState;
        }
        view.Focus();
    }
    public Viewer(string file) {
        path = file;
        Text = "KMZ 航线查看器 · 三维回放 1.34";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition = FormStartPosition.CenterScreen;
        AutoScaleDimensions = new SizeF(96, 96);
        AutoScaleMode = AutoScaleMode.Dpi;
        MinimumSize = new Size(890,640);
        ClientSize = new Size(1400,880);
        view.Dock = DockStyle.Fill;
        Controls.Add(view);
        Shown += Init;
    }
    async void Init(object sender, EventArgs e) {
        try {
            var root = Path.Combine(Program.DataPath,"runtime-1.0.3537.50");
            Directory.CreateDirectory(root);
            const string loader = "WebView2Loader.dll";
            var target = Path.Combine(root, loader);
            var bytes = Program.ReadResource(loader);
            if (!File.Exists(target) || !File.ReadAllBytes(target).SequenceEqual(bytes))
                File.WriteAllBytes(target, bytes);
            CoreWebView2Environment.SetLoaderDllFolderPath(root);
            var env = await CoreWebView2Environment.CreateAsync(null,Path.Combine(Program.DataPath,"profile"));
            await view.EnsureCoreWebView2Async(env);
            var web = view.CoreWebView2;
            web.WebMessageReceived += ReadSurface;
            web.Settings.AreDevToolsEnabled = false;
            web.Settings.AreDefaultContextMenusEnabled = false;
            web.Settings.AreBrowserAcceleratorKeysEnabled = false;
            web.Settings.IsStatusBarEnabled = false;
            web.Settings.IsZoomControlEnabled = false;
            web.Settings.IsGeneralAutofillEnabled = false;
            web.NewWindowRequested += (s,a) => {
                a.Handled = true;
                const string docs = "https://developer.dji.com/doc/cloud-api-tutorial/cn/api-reference/dji-wpml/";
                if (!a.IsUserInitiated || (a.Uri != docs+"waylines-wpml.html" && a.Uri != docs+"template-kml.html" && a.Uri != docs+"common-element.html" &&
                    a.Uri != "https://enterprise.dji.com/dock-2/specs" && a.Uri != "https://enterprise.dji.com/dock-3/specs")) return;
                try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(a.Uri){ UseShellExecute=true }); }
                catch (System.ComponentModel.Win32Exception) { MessageBox.Show(this,a.Uri,"DJI WPML"); }
            };
            web.NavigationStarting += (s,a) => {
                if (a.Uri != "about:blank" && !a.Uri.StartsWith("data:text/html",StringComparison.OrdinalIgnoreCase)) a.Cancel = true;
            };
            web.DownloadStarting += (s,a) => {
                var defer = a.GetDeferral();
                try {
                    using (var save = new SaveFileDialog { Filter="CSV 文件|*.csv", FileName=Path.GetFileName(a.ResultFilePath), DefaultExt="csv" }) {
                        a.Handled = true;
                        if (save.ShowDialog(this) == DialogResult.OK) a.ResultFilePath = save.FileName;
                        else a.Cancel = true;
                    }
                } finally { defer.Complete(); }
            };
            await web.AddScriptToExecuteOnDocumentCreatedAsync(Encoding.UTF8.GetString(Program.ReadResource("runtime.js")));
            web.NavigationCompleted += Ready;
            web.NavigateToString(Encoding.UTF8.GetString(Program.ReadResource("index.html")));
        } catch (Exception ex) { Program.Fail(ex); Close(); }
    }
    // Only the fixed public Copernicus COG bucket is accessible from the page.
    // Its server supports ranges but does not provide CORS response headers.
    static byte[] GetPart(string tile, long start, int size) {
        string key = "Copernicus_DSM_COG_10_" + tile + "_DEM";
        var req = (HttpWebRequest)WebRequest.Create("https://copernicus-dem-30m.s3.amazonaws.com/" + key + "/" + key + ".tif");
        req.AllowAutoRedirect = false;
        req.Timeout = req.ReadWriteTimeout = 16000;
        req.AddRange(start, start + size - 1);
        using (var response = (HttpWebResponse)req.GetResponse()) {
            if (response.StatusCode != HttpStatusCode.PartialContent || response.ContentLength != size ||
                !(response.Headers["Content-Range"] ?? "").StartsWith("bytes " + start + "-" + (start+size-1) + "/"))
                throw new InvalidDataException();
            using (var stream = response.GetResponseStream())
            using (var reader = new BinaryReader(stream)) {
                var bytes = reader.ReadBytes(size);
                if (bytes.Length != size) throw new EndOfStreamException();
                return bytes;
            }
        }
    }
    async void ReadSurface(object sender, CoreWebView2WebMessageReceivedEventArgs e) {
        string message;
        try { message = e.TryGetWebMessageAsString(); } catch (ArgumentException) { return; }
        if (message == "airframe|3TD" || message == "airframe|4TD") {
            var model = message.Substring(9);
            var cache = Path.Combine(Program.DataPath,"airframes",model+".cad");
            try {
                var payload = await Task.Run(() => {
                    var file = new FileInfo(cache);
                    if (!file.Exists || file.Length > 6000000) return null;
                    return Convert.ToBase64String(File.ReadAllBytes(cache));
                });
                if (payload != null && !IsDisposed && !Disposing && !view.IsDisposed)
                    view.CoreWebView2.PostWebMessageAsJson("{\"airframe\":\""+model+"\",\"payload\":\""+payload+"\"}");
            } catch (IOException) { } catch (UnauthorizedAccessException) { }
            return;
        }
        if (message == "screen|1" || message == "screen|0") {
            FullMap(message == "screen|1");
            return;
        }
        var match = Regex.Match(message ?? "", @"^cop\|([1-9][0-9]{0,8})\|([NS][0-9]{2}_00_[EW][0-9]{3}_00)\|([0-9]{1,10})\|([0-9]{1,7})$");
        if (!match.Success) return;
        var id = match.Groups[1].Value;
        var tile = match.Groups[2].Value;
        var start = long.Parse(match.Groups[3].Value);
        var size = int.Parse(match.Groups[4].Value);
        if (size < 1 || size > 5242880) return;
        string data = "";
        try {
            data = await Task.Run(() => Convert.ToBase64String(GetPart(tile, start, size)));
        } catch (Exception ex) {
#if TEST
            File.AppendAllText("build/part.log", ex.ToString() + "\n");
#else
            System.Diagnostics.Debug.WriteLine(ex.Message);
#endif
        }
        if (!IsDisposed && !Disposing && !view.IsDisposed)
            view.CoreWebView2.PostWebMessageAsJson("{\"partId\":" + id + ",\"part\":\"" + data + "\"}");
    }
    void OpenArgument() {
        if (String.IsNullOrWhiteSpace(path)) return;
        var file = new FileInfo(path);
        if (!file.Exists || file.Length > 104857600 || !new[]{".kml",".kmz",".wpml"}.Contains(file.Extension.ToLowerInvariant()))
            throw new InvalidDataException("请选择 100 MB 以内的 KMZ、KML 或 WPML 文件。");
        var data = Convert.ToBase64String(File.ReadAllBytes(file.FullName));
        view.CoreWebView2.PostWebMessageAsJson("{\"name\":\"" + file.Name + "\",\"content\":\"" + data + "\"}");
    }
    void Ready(object sender, CoreWebView2NavigationCompletedEventArgs e) {
        view.CoreWebView2.NavigationCompleted -= Ready;
        try {
            if (!e.IsSuccess) throw new Exception(e.WebErrorStatus.ToString());
            view.Focus();
            // Optional evaluation data stays beside the portable executable.
            var folder = Path.Combine(Application.StartupPath, "地图数据");
            var tif = new FileInfo(Path.Combine(folder, "园区地形.tif"));
            var geo = new FileInfo(Path.Combine(folder, "园区建筑.geojson"));
            if (tif.Exists && geo.Exists && tif.Length < 1048576 && geo.Length < 4194304) {
                try {
                    view.CoreWebView2.PostWebMessageAsJson("{\"terrain\":\"" +
                        Convert.ToBase64String(File.ReadAllBytes(tif.FullName)) + "\",\"models\":\"" +
                        Convert.ToBase64String(File.ReadAllBytes(geo.FullName)) + "\"}");
                } catch (IOException) {} catch (UnauthorizedAccessException) {}
            }
            OpenArgument();
#if TEST
            TestRun();
#endif
        } catch (Exception ex) {
#if TEST
            Program.Fail(ex); Close();
#else
            MessageBox.Show(this, ex.Message, "无法打开文件");
#endif
        }
    }
#if TEST
    async void TestRun() {
        try {
            if (path != null && Environment.GetEnvironmentVariable("KMZ_TEST_INTERACTION") == "1") {
                await Task.Delay(500);
                await view.ExecuteScriptAsync(@"window.trace=[];
                    new PerformanceObserver(list=>{for(const e of list.getEntries())if(e.name==='click'||e.name==='pointerdown'||e.name==='pointerup')
                       trace.push([e.name, Math.round(e.startTime), Math.round(e.processingStart-e.startTime),Math.round(e.processingEnd-e.processingStart),e.duration])}).observe({type:'event',durationThreshold:16});
                    new PerformanceObserver(list=>{for(const e of list.getEntries())trace.push(['long', Math.round(e.startTime),Math.round(e.duration)])}).observe({type:'longtask'});
                    document.addEventListener('click',e=>{
                      const start=e.timeStamp;
                      requestAnimationFrame(()=>{const first=performance.now();requestAnimationFrame(()=>trace.push(['frames',Math.round(start),Math.round(first-start),Math.round(performance.now()-start),document.querySelector('dialog:is([open],:popover-open)')?.id]))})
                    },true);
                    document.getElementById('openPlay').click()");
                await Task.Delay(600);
                var client=view.CoreWebView2;
                var resultFile="build/input-times.txt";
                File.WriteAllText(resultFile,"");
                foreach (string mode in new[]{"idle","route","chase","fpv"}) {
                    if(mode=="idle")await view.ExecuteScriptAsync("document.querySelector('[data-tab=\"1\"]').click()");
                    else await view.ExecuteScriptAsync("document.querySelector('[data-camera="+mode+"]').click();if(!document.querySelector('#playToggle[aria-pressed=true]'))document.getElementById('playToggle').click()");
                    await Task.Delay(mode=="chase"?120:450);
                    foreach(string id in new[]{"simOpen","simClose","finishButton","closeFinish","simOpen","simClose"}) {
                        var point=await view.ExecuteScriptAsync("(()=>{const b=document.getElementById('"+id+"').getBoundingClientRect();return {x:Math.round(b.x+b.width/2),y:Math.round(b.y+b.height/2)}})()");
                        var clock=System.Diagnostics.Stopwatch.StartNew();
                        foreach(var kind in new[]{"mouseMoved","mousePressed","mouseReleased"}) {
                            var data=point.TrimEnd('}')+",\"type\":\""+kind+"\",\"button\":\"left\",\"clickCount\":1}";
                            await client.CallDevToolsProtocolMethodAsync("Input.dispatchMouseEvent",data);
                            if (kind=="mousePressed" && id=="simOpen" && mode=="idle") {
                                if (await view.ExecuteScriptAsync(@"document.getElementById('simDialog').matches(':is([open],:popover-open)') &&
                                    document.getElementById('simLimits').textContent.length>0 &&
                                    [...document.querySelectorAll('#simulation input')].every(i=>i.value && i.clientWidth>0)")!="true")
                                    throw new Exception("Settings not ready on mouse press");
                                using(var stream=File.Create("build/settings-pressed.png"))
                                    await client.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,stream);
                            }
                        }
                        var sent=clock.ElapsedMilliseconds;
                        await Task.Delay(210);
                        var details=await view.ExecuteScriptAsync("JSON.stringify([trace.splice(0),document.querySelector('dialog:is([open],:popover-open)')?.id, document.getElementById('seek').value])");
                        File.AppendAllText(resultFile,mode+" "+id+" "+sent+" "+details.Replace("\\\"","\"")+"\n");
                    }
                }
                return;
            }
            if (path != null && Environment.GetEnvironmentVariable("KMZ_TEST_DIALOGS") == "1") {
                await Task.Delay(600);
                await view.ExecuteScriptAsync(@"document.getElementById('openPlay').click();
                    document.querySelector('[data-camera=chase]').click();
                    const slider=document.getElementById('seek');
                    slider.value=Number(slider.max)*.54;
                    slider.dispatchEvent(new Event('input'))");
                await Task.Delay(950);
                string report = "";
                foreach(string id in new[]{"finishButton","closeFinish","simOpen","simClose","playInfo","playHelp button","rangeTime","timing button","simOpen","simulation .primary"}){
                    if(id=="finishButton")await view.ExecuteScriptAsync("document.getElementById('playToggle').click()");
                    await Task.Delay(270);
                    var elapsed=await view.ExecuteScriptAsync("(()=>{const b=document.querySelector('#"+id+"');const t=performance.now(); b.click();return {ms:performance.now()-t,playing:document.getElementById('playToggle').getAttribute('aria-pressed'),position:document.getElementById('seek').value,modal:document.querySelector('dialog:is([open],:popover-open)')?.id}})()");
                    report+=id+" "+elapsed+"\n";
                }
                await Task.Delay(300);
                report+=await view.ExecuteScriptAsync("document.getElementById('playToggle').getAttribute('aria-pressed') + '/' + document.getElementById('seek').value");
                File.WriteAllText("build/dialog-times.txt",report);
                return;
            }
            if (path != null && Environment.GetEnvironmentVariable("KMZ_TEST_PLAYER") == "1") {
                await Task.Delay(500);
                var rect = Bounds;
                var screen = Screen.FromHandle(Handle).Bounds;
                await view.ExecuteScriptAsync("document.getElementById('openPlay').click();document.getElementById('rangeA').value=98;document.getElementById('rangeB').value=100;document.getElementById('rangeB').dispatchEvent(new Event('change'));document.getElementById('fullScreen').click()");
                await Task.Delay(550);
                if (!mapFull || Bounds != screen || FormBorderStyle != FormBorderStyle.None) throw new Exception("Screen size mismatch " + Bounds + " / " + screen);
                await view.ExecuteScriptAsync("document.getElementById('playToggle').click()");
                await Task.Delay(1800);
                await view.ExecuteScriptAsync("document.getElementById('playToggle').click()");
                // Exercise the actual clock, then seek deterministically through
                // waypoint 98's timed hover and the departure towards 99.
                if (await view.ExecuteScriptAsync("Number(document.getElementById('seek').value)>0")!="true")
                    throw new Exception("Playback did not advance");
                const string readFrame = "(t=>{const s=document.getElementById('seek');s.value=t;s.dispatchEvent(new Event('input'));return document.getElementById('player').innerText})";
                string zoom = await view.ExecuteScriptAsync(readFrame+"(0.9)");
                if (!zoom.Contains("变焦")) throw new Exception("Unexpected zoom " + zoom);
                string phase = await view.ExecuteScriptAsync(readFrame+"(1.4)");
                if (!phase.Contains("航点 98") || !phase.Contains("到点停") || !phase.Contains("悬停") || !phase.Contains("168 mm"))
                    throw new Exception("Unexpected hold " + phase);
                string capture = await view.ExecuteScriptAsync(readFrame+"(1.9)");
                if (!capture.Contains("拍照") || !capture.Contains("168 mm")) throw new Exception("Unexpected capture " + capture);
                string leaving = await view.ExecuteScriptAsync(readFrame+"(3.4)");
                if (!leaving.Contains("98 → 99") || !leaving.Contains("过点不停") || !leaving.Contains("机头平滑过渡") || !leaving.Contains("24 mm"))
                    throw new Exception("Unexpected departure " + leaving);
                phase += "\n" + leaving;
                using(var stream=File.Create("build/fullplay.png"))
                    await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, stream);
                await view.ExecuteScriptAsync("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");
                await Task.Delay(400);
                if (mapFull || Bounds != rect || FormBorderStyle != FormBorderStyle.Sizable) throw new Exception("Window not restored " + Bounds + " / " + rect);
                foreach (string name in new[]{"model","chase","fpv","route"}) {
                    await view.ExecuteScriptAsync("document.querySelector('[data-camera="+name+"]').click()");
                    await Task.Delay(500);
                    if (name == "chase") {
                        for(int n=0;n<60;n++){
                            if(await view.ExecuteScriptAsync("document.getElementById('cameraStatus').innerText.includes('距模型表面')")=="true") break;
                            await Task.Delay(250);
                        }
                    }
                    if (await view.ExecuteScriptAsync("document.querySelector('[data-camera="+name+"]').classList.contains('on')")!="true")
                        throw new Exception("Camera mode failed: "+name);
                    phase += "\n" + name + " " + await view.ExecuteScriptAsync("document.getElementById('cameraStatus').textContent");
                    using(var output=File.Create("build/native-"+name+".png"))
                        await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, output);
                }
                await view.ExecuteScriptAsync("document.getElementById('openLab').click()");
                await Task.Delay(700);
                if(await view.ExecuteScriptAsync("document.getElementById('modelLab').open && document.querySelector('#labTelemetry b').textContent.length>0")!="true")
                    throw new Exception("Model lab did not render");
                using(var output=File.Create("build/native-lab.png"))
                    await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, output);
                await view.ExecuteScriptAsync("document.getElementById('labExit').click();document.querySelector('[data-camera=chase]').click();document.getElementById('playToggle').click()");
                await Task.Delay(550);
                phase += "\nclose handler ms " + await view.ExecuteScriptAsync("(()=>{const t=performance.now();document.getElementById('closePlay').click();return performance.now()-t})()");
                await Task.Delay(450);
                if(await view.ExecuteScriptAsync("document.getElementById('player').hidden && document.getElementById('aircraft').hidden && document.querySelector('#chart svg')?.clientHeight>0 && !document.querySelector('#flightSummary')")!="true")
                    throw new Exception("Unable to restore map from active playback");
                File.WriteAllText("build/play-result.txt","PASS "+rect+" -> "+screen+" -> "+Bounds+"\n"+phase);
            }
            if (path != null && Environment.GetEnvironmentVariable("KMZ_TEST_COMPARE") == "1") {
                await Task.Delay(800);
                await view.ExecuteScriptAsync("for(let i=0;i<97;i++)document.getElementById('next').click();document.getElementById('compare').click()");
                for (int i=0;i<130;i++) {
                    await Task.Delay(250);
                    if (await view.ExecuteScriptAsync("!!document.querySelector('#compareResult[data-ready]')")=="true") break;
                }
                await view.ExecuteScriptAsync("document.getElementById('switchDSM')?.click();document.getElementById('compareResult')?.scrollIntoView()");
            }
            if (path != null && Environment.GetEnvironmentVariable("KMZ_TEST_ONLINE") == "1") {
                await System.Threading.Tasks.Task.Delay(450);
                await view.ExecuteScriptAsync("document.getElementById('onlineBuildings').click()");
                for (int i=0; i<115; i++) {
                    await System.Threading.Tasks.Task.Delay(250);
                    if (await view.ExecuteScriptAsync("/区域 .* 个|楼模请求失败|未匹配楼模/.test(document.getElementById('plane').textContent)")=="true") break;
                }
                await view.ExecuteScriptAsync("document.querySelector('[data-tab=\"1\"]').click()");
            }
            if (path != null && Environment.GetEnvironmentVariable("KMZ_TEST_PARK") == "1") {
                await view.ExecuteScriptAsync("document.getElementById('openSurvey').click();document.getElementById('loadPark').click()");
                await System.Threading.Tasks.Task.Delay(750);
                await view.ExecuteScriptAsync("document.querySelector('[data-tab=\"1\"]').click()");
            }
            if (path == null) {
                foreach (var layer in new[] {"amap", "aerial"}) {
                    await view.ExecuteScriptAsync("document.querySelector('[data-layer=" + layer + "]').click()");
                    var watch = System.Diagnostics.Stopwatch.StartNew();
                    string count = "";
                    do {
                        await System.Threading.Tasks.Task.Delay(120);
                        count = await view.ExecuteScriptAsync("document.querySelectorAll('.leaflet-tile-loaded').length + '/' + document.querySelectorAll('.leaflet-tile').length");
                        var values = count.Trim('"').Split('/');
                        if (values[0] != "0" && values[0] == values[1]) break;
                    } while (watch.ElapsedMilliseconds < 9000);
                    File.AppendAllText("build/tiles.log",layer + " " + count + " " + watch.ElapsedMilliseconds + "ms\n");
                }
                for (int i=0; i<110; i++) {
                    await System.Threading.Tasks.Task.Delay(250);
                    if (await view.ExecuteScriptAsync("document.getElementById('plane').textContent.includes('建筑示意') && document.getElementById('plane').textContent.includes('地形已加载')")=="true") break;
                }
            }
            await System.Threading.Tasks.Task.Delay(1200);
            File.WriteAllText("build/native.txt", await view.ExecuteScriptAsync("document.body.innerText"));
            using(var stream=File.Create("build/native.png"))
                await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, stream);
        } catch(Exception ex) { Program.Fail(ex); } finally { Close(); }
    }
#endif
}
