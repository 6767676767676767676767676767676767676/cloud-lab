// SPDX-License-Identifier: GPL-3.0-or-later
// Eyes and hands of a cloud test machine: one command per stdin line (tab separated), one JSON answer per stdout line.
//   res W H | minimize | wins | front HWND | click X Y [right] | move X Y | key VK [alt|ctrl] | hold VK MS | wheel N
//   grab NAME                      keep the whole screen in memory under NAME
//   save NAME PATH [X Y W H] [MAX] write it (or a part) as JPEG, at most MAX pixels wide
//   ink NAME X Y W H ...           share of pixels in each box that stand out from the box's median grey
//   diff A B X Y W H               share of pixels that differ between two grabs
//   watch X Y W H MS HWND          look at that part of the screen 60 times a second from now on, and at the shape of the window HWND
//   watched                        wait for the end: times of the pictures, changes of the window [t, shown, x, y, region boxes or null]
//   seen first|last X Y W H ...    per picture, one 1 or 0 per box: whether it holds what the first or last picture has there ('-': too flat to tell)
//   pick N NAME                    picture N as a grab
using System; using System.Collections.Generic; using System.Drawing; using System.Drawing.Imaging; using System.Globalization; using System.ComponentModel;
using System.IO; using System.Runtime.InteropServices; using System.Text; using System.Threading; using System.Web.Script.Serialization;
static class Desk {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] struct POINT { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] struct MI { public int dx, dy; public uint data, flags, time; public IntPtr ex; }
  [StructLayout(LayoutKind.Sequential)] struct KI { public ushort vk, scan; public uint flags, time; public IntPtr ex; }
  [StructLayout(LayoutKind.Explicit)] struct U { [FieldOffset(0)] public MI m; [FieldOffset(0)] public KI k; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public U u; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct DEVMODE {
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dev; public short ver, drv, size, extra; public int fields, px, py, orient, fixedOut;
    public short color, duplex, yres, tt, collate; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string form; public short log;
    public int bpp, w, h, flags, freq, a, b, c, d, e, f, g, i; }
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr h, ref POINT p);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int n);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool on);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int n);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int t, uint f);
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint c, uint t);
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] i, int cb);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool EnumDisplaySettings(string d, int n, ref DEVMODE m);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int ChangeDisplaySettings(ref DEVMODE m, int f);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint a, bool i, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, int f, StringBuilder s, ref int n);
  [DllImport("kernel32.dll")] static extern bool IsWow64Process(IntPtr h, out bool w);
  [DllImport("kernel32.dll")] static extern bool ReadProcessMemory(IntPtr h, IntPtr at, byte[] b, IntPtr n, out IntPtr got);
  [DllImport("ntdll.dll")] static extern int NtQueryInformationProcess(IntPtr h, int cls, byte[] b, int n, out int got);
  [DllImport("advapi32.dll")] static extern bool OpenProcessToken(IntPtr h, uint a, out IntPtr t);
  [DllImport("advapi32.dll")] static extern bool GetTokenInformation(IntPtr t, int cls, byte[] b, int n, out int got);
  [DllImport("psapi.dll")] static extern bool EnumProcessModulesEx(IntPtr h, IntPtr[] m, int n, out int need, uint filter);
  [DllImport("psapi.dll", CharSet = CharSet.Unicode)] static extern uint GetModuleFileNameEx(IntPtr h, IntPtr m, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  static byte[] Peek(IntPtr h, long at, int n) { var b = new byte[n]; IntPtr got; return ReadProcessMemory(h, new IntPtr(at), b, new IntPtr(n), out got) ? b : new byte[n]; }
  /* how a process was started: command line, parent, environment, rights, and the libraries in it */
  static object Proc(uint pid, IntPtr w) {
    var h = OpenProcess(0x1410, false, pid); if (h == IntPtr.Zero) return new { error = "not opened" };
    try {
      bool wow; IsWow64Process(h, out wow); int got; var basic = new byte[48]; NtQueryInformationProcess(h, 0, basic, 48, out got); uint parent = (uint)BitConverter.ToInt64(basic, 40); string line; byte[] env;
      if (wow) { var q = new byte[8]; NtQueryInformationProcess(h, 26, q, 8, out got); long p = BitConverter.ToUInt32(Peek(h, BitConverter.ToInt64(q, 0) + 0x10, 4), 0); var u = Peek(h, p + 0x40, 8); line = Encoding.Unicode.GetString(Peek(h, BitConverter.ToUInt32(u, 4), BitConverter.ToUInt16(u, 0))); env = Peek(h, BitConverter.ToUInt32(Peek(h, p + 0x48, 4), 0), (int)Math.Min(65536, BitConverter.ToUInt32(Peek(h, p + 0x290, 4), 0))); }
      else { long p = BitConverter.ToInt64(Peek(h, BitConverter.ToInt64(basic, 8) + 0x20, 8), 0); var u = Peek(h, p + 0x70, 16); line = Encoding.Unicode.GetString(Peek(h, BitConverter.ToInt64(u, 8), BitConverter.ToUInt16(u, 0))); env = Peek(h, BitConverter.ToInt64(Peek(h, p + 0x80, 8), 0), (int)Math.Min(65536, BitConverter.ToInt64(Peek(h, p + 0x3F0, 8), 0))); }
      IntPtr t; bool admin = false; if (OpenProcessToken(h, 8, out t)) { var e = new byte[4]; GetTokenInformation(t, 20, e, 4, out got); admin = e[0] != 0; CloseHandle(t); }
      var m = new IntPtr[1024]; int need; var dlls = new List<string>(); if (EnumProcessModulesEx(h, m, m.Length * IntPtr.Size, out need, 3)) for (int i = 0; i < Math.Min(m.Length, need / IntPtr.Size); i++) { var s = new StringBuilder(1024); GetModuleFileNameEx(h, m[i], s, 1024); dlls.Add(s.ToString()); }
      return new { wow, line, parent, parentPath = PathOf(parent), admin, env = Encoding.Unicode.GetString(env).Split('\0'), style = GetWindowLong(w, -16).ToString("x8"), ex = GetWindowLong(w, -20).ToString("x8"), dlls };
    } finally { CloseHandle(h); }
  }
  static readonly Dictionary<string, Bitmap> Frames = new Dictionary<string, Bitmap>();
  static string PathOf(uint pid) { var h = OpenProcess(0x1000, false, pid); if (h == IntPtr.Zero) return ""; var s = new StringBuilder(1024); int n = 1024; bool ok = QueryFullProcessImageName(h, 0, s, ref n); CloseHandle(h); return ok ? s.ToString() : ""; }
  static List<object> Wins() {
    var o = new List<object>(); var fg = GetForegroundWindow();
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      uint pid; GetWindowThreadProcessId(h, out pid); var t = new StringBuilder(256); GetWindowText(h, t, 256); var c = new StringBuilder(256); GetClassName(h, c, 256);
      RECT r, k; GetWindowRect(h, out r); GetClientRect(h, out k); var p = new POINT(); ClientToScreen(h, ref p);
      o.Add(new { hwnd = h.ToInt64(), pid, title = t.ToString(), cls = c.ToString(), rect = new[] { r.L, r.T, r.R - r.L, r.B - r.T }, client = new[] { p.X, p.Y, k.R, k.B }, min = IsIconic(h), fg = h == fg, path = PathOf(pid) });
      return true; }, IntPtr.Zero);
    return o;
  }
  static void Front(IntPtr w) {
    uint d; uint t = GetWindowThreadProcessId(GetForegroundWindow(), out d), me = GetCurrentThreadId(); bool at = t != 0 && t != me && AttachThreadInput(me, t, true);
    try { if (IsIconic(w)) ShowWindow(w, 9); BringWindowToTop(w); SetForegroundWindow(w); } finally { if (at) AttachThreadInput(me, t, false); }
    if (GetForegroundWindow() == w) return; Key(0x12, false); Key(0x12, true); SetForegroundWindow(w); // Windows lets only the program with the last input change it: Alt was ours
  }
  [DllImport("user32.dll")] static extern bool GetClipCursor(out RECT r);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
  // S62 puts the pointer back where it was after a jump (SetCursorPos) and lets go of it once the mouse itself moves, as under a hand
  static void Glide(int x, int y) {
    for (int k = 24; k > 0; k--) { POINT q; GetCursorPos(out q); var i = new INPUT(); i.u.m.dx = (int)Math.Round((x - q.X) / (double)k); i.u.m.dy = (int)Math.Round((y - q.Y) / (double)k); i.u.m.flags = 1; SendInput(1, new[] { i }, Marshal.SizeOf(typeof(INPUT))); Thread.Sleep(16); }
  }
  static void Mouse(uint flags, uint data) { var i = new INPUT(); i.u.m.flags = flags; i.u.m.data = data; SendInput(1, new[] { i }, Marshal.SizeOf(typeof(INPUT))); }
  static void Key(int vk, bool up) { var i = new INPUT { type = 1 }; i.u.k.vk = (ushort)vk; i.u.k.scan = (ushort)MapVirtualKey((uint)vk, 0); i.u.k.flags = (uint)((up ? 2 : 0) | (vk >= 0x21 && vk <= 0x2E ? 1 : 0)); SendInput(1, new[] { i }, Marshal.SizeOf(typeof(INPUT))); }
  static Bitmap Screen() { int w = GetSystemMetrics(0), h = GetSystemMetrics(1); var b = new Bitmap(w, h, PixelFormat.Format24bppRgb); using (var g = Graphics.FromImage(b)) g.CopyFromScreen(0, 0, 0, 0, b.Size); return b; }
  static byte[] Grey(Bitmap b, int x, int y, int w, int h) {
    var r = Rectangle.Intersect(new Rectangle(0, 0, b.Width, b.Height), new Rectangle(x, y, w, h)); if (r.Width < 1 || r.Height < 1) return new byte[0];
    var d = b.LockBits(r, ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb); var row = new byte[r.Width * 3]; var o = new byte[r.Width * r.Height];
    for (int j = 0; j < r.Height; j++) { Marshal.Copy(d.Scan0 + j * d.Stride, row, 0, row.Length); for (int i = 0; i < r.Width; i++) o[j * r.Width + i] = (byte)((row[i * 3] * 114 + row[i * 3 + 1] * 587 + row[i * 3 + 2] * 299) / 1000); }
    b.UnlockBits(d); return o;
  }
  [DllImport("winmm.dll")] static extern uint timeBeginPeriod(uint ms);
  [DllImport("gdi32.dll")] static extern IntPtr CreateRectRgn(int a, int b, int c, int d);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowRgn(IntPtr h, IntPtr r);
  [DllImport("gdi32.dll")] static extern uint GetRegionData(IntPtr r, uint n, byte[] b);
  static Thread Watcher; static readonly List<byte[]> Seen = new List<byte[]>(); static readonly List<double> Times = new List<double>(); static readonly List<object> Shapes = new List<object>(); static Rectangle Part;
  static double Now() { return (DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds; }
  static int[] Region(IntPtr h) {
    var r = CreateRectRgn(0, 0, 0, 0); try { if (GetWindowRgn(h, r) == 0) return null; uint n = GetRegionData(r, 0, null); var b = new byte[Math.Max(32, n)]; GetRegionData(r, n, b); var o = new int[(b.Length - 32) / 4]; Buffer.BlockCopy(b, 32, o, 0, o.Length * 4); return o; } finally { DeleteObject(r); }
  }
  /* the last seconds of a part of the screen, all the time: what happens without a press is only known afterwards, from the logs */
  static Rectangle Around; static volatile bool Rolling, Away; static readonly List<KeyValuePair<double, Bitmap>> Ring = new List<KeyValuePair<double, Bitmap>>();
  static void Roll() {
    var clock = System.Diagnostics.Stopwatch.StartNew(); double start = Now(); while (Rolling) { double t = clock.Elapsed.TotalMilliseconds; Bitmap b = null;
      lock (Ring) if (Ring.Count >= 130) { b = Ring[0].Value; Ring.RemoveAt(0); } if (b == null) b = new Bitmap(Around.Width, Around.Height, PixelFormat.Format24bppRgb);
      try { using (var g = Graphics.FromImage(b)) g.CopyFromScreen(Around.X, Around.Y, 0, 0, b.Size); lock (Ring) Ring.Add(new KeyValuePair<double, Bitmap>(start + clock.Elapsed.TotalMilliseconds, b)); } catch (Win32Exception) { b.Dispose(); }
      int rest = (int)(30 - (clock.Elapsed.TotalMilliseconds - t)); if (rest > 0) Thread.Sleep(rest); }
  }
  static void Jpeg(Bitmap b, Rectangle r, string file, int max) {
    double k = max > 0 && r.Width > max ? (double)max / r.Width : 1; using (var o = new Bitmap((int)(r.Width * k), Math.Max(1, (int)(r.Height * k)), PixelFormat.Format24bppRgb)) using (var g = Graphics.FromImage(o)) {
      g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic; g.DrawImage(b, new Rectangle(0, 0, o.Width, o.Height), r, GraphicsUnit.Pixel); var p = new EncoderParameters(1); p.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 85L); foreach (var c in ImageCodecInfo.GetImageEncoders()) if (c.MimeType == "image/jpeg") o.Save(file, c, p); }
  }
  static void Watch(int ms, IntPtr w) {
    var clock = System.Diagnostics.Stopwatch.StartNew(); double start = Now(), next = 0; string was = null;
    /* a picture already waits for the screen to change: turning it grey in between misses every other one, so another thread does that */
    var raw = new System.Collections.Concurrent.BlockingCollection<Bitmap>(); var free = new System.Collections.Concurrent.ConcurrentBag<Bitmap>(); for (int i = 0; i < 12; i++) free.Add(new Bitmap(Part.Width, Part.Height, PixelFormat.Format24bppRgb));
    var grey = new Thread(() => { foreach (var x in raw.GetConsumingEnumerable()) { Seen.Add(Grey(x, 0, 0, x.Width, x.Height)); free.Add(x); } }) { IsBackground = true }; grey.Start();
    while (clock.ElapsedMilliseconds < ms) {
      Bitmap b; if (!free.TryTake(out b)) b = new Bitmap(Part.Width, Part.Height, PixelFormat.Format24bppRgb);
      try { using (var g = Graphics.FromImage(b)) g.CopyFromScreen(Part.X, Part.Y, 0, 0, b.Size); Times.Add(Math.Round(start + clock.Elapsed.TotalMilliseconds, 1)); raw.Add(b); } catch (Win32Exception) { free.Add(b); }
      if (w != IntPtr.Zero) { RECT r; bool up = IsWindowVisible(w) && GetWindowRect(w, out r); GetWindowRect(w, out r); var shape = Region(w); string s = up + "," + r.L + "," + r.T + "," + (shape == null ? "" : string.Join(",", shape)); if (s != was) { was = s; Shapes.Add(new object[] { Math.Round(start + clock.Elapsed.TotalMilliseconds, 1), up, r.L, r.T, shape }); } }
      next = Math.Max(next + 1000.0 / 60, clock.Elapsed.TotalMilliseconds - 8); int rest = (int)(next - clock.Elapsed.TotalMilliseconds) - 6; if (rest > 0) Thread.Sleep(rest);
    }
    raw.CompleteAdding(); grey.Join(); Bitmap y; while (free.TryTake(out y)) y.Dispose();
  }
  /* the same letter, brighter or darker, on a background that moves: correlation of the two patches */
  static double Like(byte[] a, byte[] b, Rectangle r, out double spread) {
    double sa = 0, sb = 0, aa = 0, bb = 0, ab = 0; int n = r.Width * r.Height; for (int y = r.Y; y < r.Bottom; y++) for (int x = r.X; x < r.Right; x++) { double p = a[y * Part.Width + x], q = b[y * Part.Width + x]; sa += p; sb += q; aa += p * p; bb += q * q; ab += p * q; }
    double va = aa / n - sa / n * sa / n, vb = bb / n - sb / n * sb / n; spread = Math.Sqrt(Math.Max(0, va)); return va < 1 || vb < 1 ? 0 : (ab / n - sa / n * sb / n) / Math.Sqrt(va * vb);
  }
  static double Ink(byte[] g) { if (g.Length < 16) return 0; var s = (byte[])g.Clone(); Array.Sort(s); int m = s[s.Length / 2], n = 0; foreach (var v in g) if (Math.Abs(v - m) > 70) n++; return Math.Round((double)n / g.Length, 4); }
  static object Run(string[] a) {
    Func<int, int> n = k => (int)double.Parse(a[k], CultureInfo.InvariantCulture);
    switch (a[0]) {
      case "res": { var m = new DEVMODE(); m.size = (short)Marshal.SizeOf(typeof(DEVMODE)); EnumDisplaySettings(null, -1, ref m); m.w = n(1); m.h = n(2); m.fields = 0x180000; return ChangeDisplaySettings(ref m, 0); }
      case "minimize": { int c = 0; EnumWindows((h, l) => { var s = new StringBuilder(256); GetClassName(h, s, 256); if (IsWindowVisible(h) && (s.ToString() == "CASCADIA_HOSTING_WINDOW_CLASS" || s.ToString() == "ConsoleWindowClass")) { ShowWindow(h, 6); c++; } return true; }, IntPtr.Zero); return c; }
      case "wins": return Wins();
      case "front": { var w = new IntPtr(long.Parse(a[1])); var t = new Thread(() => Front(w)) { IsBackground = true }; t.Start(); t.Join(4000); } // a game that is not answering would hold this thread for good
        Thread.Sleep(120); return GetForegroundWindow().ToInt64();
      case "click": { bool right = a.Length > 3 && a[3] == "right"; SetCursorPos(n(1), n(2)); Thread.Sleep(120); POINT q; GetCursorPos(out q); if (Math.Abs(q.X - n(1)) + Math.Abs(q.Y - n(2)) > 4) Glide(n(1), n(2)); Mouse(right ? 8u : 2u, 0); Thread.Sleep(a.Length > 4 ? n(4) : 70); Mouse(right ? 16u : 4u, 0); return true; }
      case "move": return SetCursorPos(n(1), n(2));
      case "pointer": { RECT c; POINT q; GetClipCursor(out c); GetCursorPos(out q); return new[] { q.X, q.Y, c.L, c.T, c.R, c.B }; }
      case "wheel": Mouse(0x800, unchecked((uint)(n(1) * 120))); return true;
      case "key": { int mod = a.Length > 2 ? (a[2] == "alt" ? 0x12 : a[2] == "ctrl" ? 0x11 : 0) : 0; if (mod != 0) { Key(mod, false); Thread.Sleep(40); } Key(n(1), false); Thread.Sleep(70); Key(n(1), true); if (mod != 0) { Thread.Sleep(40); Key(mod, true); } return true; }
      case "hold": Key(n(1), false); Thread.Sleep(n(2)); Key(n(1), true); return true;
      case "grab": { Bitmap old; if (Frames.TryGetValue(a[1], out old)) old.Dispose(); var b = Screen(); Frames[a[1]] = b; return new[] { b.Width, b.Height }; }
      case "save": {
        var b = Frames[a[1]]; var r = a.Length > 6 ? Rectangle.Intersect(new Rectangle(0, 0, b.Width, b.Height), new Rectangle(n(3), n(4), n(5), n(6))) : Rectangle.Empty; if (r.Width < 2 || r.Height < 2) r = new Rectangle(0, 0, b.Width, b.Height); // a window that is just opening has no size yet
        int max = a.Length == 4 ? n(3) : a.Length > 7 ? n(7) : 0; double k = max > 0 && r.Width > max ? (double)max / r.Width : 1;
        using (var o = new Bitmap((int)(r.Width * k), Math.Max(1, (int)(r.Height * k)), PixelFormat.Format24bppRgb)) using (var g = Graphics.FromImage(o)) {
          g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic; g.DrawImage(b, new Rectangle(0, 0, o.Width, o.Height), r, GraphicsUnit.Pixel);
          var p = new EncoderParameters(1); p.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 88L); foreach (var c in ImageCodecInfo.GetImageEncoders()) if (c.MimeType == "image/jpeg") o.Save(a[2], c, p); }
        return true; }
      case "watch": { Part = Rectangle.Intersect(new Rectangle(0, 0, GetSystemMetrics(0), GetSystemMetrics(1)), new Rectangle(n(1), n(2), n(3), n(4))); Seen.Clear(); Times.Clear(); Shapes.Clear(); if (Part.Width < 8 || Part.Height < 8) return false;
        int ms = n(5); var w = new IntPtr(long.Parse(a[6])); timeBeginPeriod(1); Watcher = new Thread(() => Watch(ms, w)) { IsBackground = true, Priority = ThreadPriority.AboveNormal }; Watcher.Start(); return true; }
      case "watched": if (Watcher != null) Watcher.Join(); Watcher = null; return new { times = Times, windows = Shapes };
      case "seen": { var o = new List<string>(); if (Seen.Count == 0) return o; var k = Seen[a[1] == "last" ? Seen.Count - 1 : 0]; foreach (var f in Seen) { var s = new StringBuilder(); for (int i = 2; i + 3 < a.Length; i += 4) {
            var r = Rectangle.Intersect(new Rectangle(0, 0, Part.Width, Part.Height), new Rectangle(n(i) - Part.X, n(i + 1) - Part.Y, n(i + 2), n(i + 3))); double spread = 0, like = r.Width < 4 || r.Height < 4 ? 0 : Like(k, f, r, out spread); s.Append(spread < 10 ? '-' : like >= .5 ? '1' : '0'); } o.Add(s.ToString()); } return o; }
      case "away": { Away = false; var w = new IntPtr(long.Parse(a[1])); int x = n(2), y = n(3); if (a.Length < 5) return SetWindowPos(w, IntPtr.Zero, x, y, 0, 0, 0x15); Thread.Sleep(60); Away = true; new Thread(() => { while (Away) { SetWindowPos(w, IntPtr.Zero, x, y, 0, 0, 0x15); Thread.Sleep(20); } }) { IsBackground = true }.Start(); return true; } // "keep": put there again and again, MeguLit brings its window back
      case "put": return SetWindowPos(new IntPtr(long.Parse(a[1])), IntPtr.Zero, n(2), n(3), n(4), n(5), 0x14);
      case "proc": return Proc(uint.Parse(a[1]), new IntPtr(long.Parse(a[2])));
      case "levels": { var o = new List<double>(); foreach (var f in Seen) { long t = 0; foreach (var v in f) t += v; o.Add(Math.Round((double)t / f.Length, 1)); } return o; }
      case "pick": { var f = Seen[n(1)]; var b = new Bitmap(Part.Width, Part.Height, PixelFormat.Format24bppRgb); var d = b.LockBits(new Rectangle(0, 0, b.Width, b.Height), ImageLockMode.WriteOnly, PixelFormat.Format24bppRgb); var row = new byte[b.Width * 3];
        for (int y = 0; y < b.Height; y++) { for (int x = 0; x < b.Width; x++) row[x * 3] = row[x * 3 + 1] = row[x * 3 + 2] = f[y * b.Width + x]; Marshal.Copy(row, 0, d.Scan0 + y * d.Stride, row.Length); } b.UnlockBits(d); Bitmap old; if (Frames.TryGetValue(a[2], out old)) old.Dispose(); Frames[a[2]] = b; return true; }
      case "roll": { Around = Rectangle.Intersect(new Rectangle(0, 0, GetSystemMetrics(0), GetSystemMetrics(1)), new Rectangle(n(1), n(2), n(3), n(4))); if (Around.Width < 8 || Around.Height < 8) return false; timeBeginPeriod(1); Rolling = true; new Thread(Roll) { IsBackground = true }.Start(); return true; }
      case "rolled": { double from = double.Parse(a[1], CultureInfo.InvariantCulture), to = double.Parse(a[2], CultureInfo.InvariantCulture); var o = new List<object>(); var part = Rectangle.Intersect(Around, new Rectangle(n(5), n(6), n(7), n(8))); if (part.Width < 8 || part.Height < 8) part = Around; part.Offset(-Around.X, -Around.Y); lock (Ring) { byte[] was = null; foreach (var f in Ring) { if (f.Key < from || f.Key > to) continue; // only the pictures that differ from the one before
            var now = Grey(f.Value, part.X, part.Y, part.Width, part.Height); int c = 0; if (was != null) for (int i = 0; i < now.Length; i++) if (Math.Abs(now[i] - was[i]) > 20) c++; if (was != null && c < 30) { o.Add(new object[] { Math.Round(f.Key, 1), null }); continue; } was = now;
            string name = Path.GetFileName(a[3]) + "-" + o.Count.ToString("00") + ".jpg"; Jpeg(f.Value, part, Path.Combine(Path.GetDirectoryName(a[3]), name), n(4)); o.Add(new object[] { Math.Round(f.Key, 1), name }); } } return o; }
      case "ink": { var o = new List<double>(); for (int k = 2; k + 3 < a.Length; k += 4) o.Add(Ink(Grey(Frames[a[1]], n(k), n(k + 1), n(k + 2), n(k + 3)))); return o; }
      case "diff": { var x = Grey(Frames[a[1]], n(3), n(4), n(5), n(6)); var y = Grey(Frames[a[2]], n(3), n(4), n(5), n(6)); if (x.Length == 0 || x.Length != y.Length) return 1; int c = 0; for (int i = 0; i < x.Length; i++) if (Math.Abs(x[i] - y[i]) > 24) c++; return Math.Round((double)c / x.Length, 4); }
    }
    throw new Exception("unknown command " + a[0]);
  }
  static void Main() {
    SetProcessDPIAware(); Console.InputEncoding = new UTF8Encoding(false); var o = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true }; var js = new JavaScriptSerializer { MaxJsonLength = 1 << 26 };
    for (string l; (l = Console.In.ReadLine()) != null; ) { object r; try { r = new { ok = Run(l.TrimStart('\uFEFF').Split('\t')) }; } catch (Exception e) { r = new { error = e.Message }; } o.WriteLine(js.Serialize(r)); }
  }
}
