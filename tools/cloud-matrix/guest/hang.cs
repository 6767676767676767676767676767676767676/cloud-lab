// SPDX-License-Identifier: GPL-3.0-or-later
// hang OUT ROOT...: a program under ROOT whose window has not answered for 20 seconds leaves two small dumps in OUT, five seconds apart. 32-bit, for the 32-bit games' own stacks.
using System; using System.Collections.Generic; using System.IO; using System.Runtime.InteropServices; using System.Text; using System.Threading;
static class Hang {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsHungAppWindow(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint a, bool i, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, int f, StringBuilder s, ref int n);
  [DllImport("dbghelp.dll", SetLastError = true)] static extern bool MiniDumpWriteDump(IntPtr p, uint pid, IntPtr file, uint type, IntPtr e, IntPtr u, IntPtr c);
  static string PathOf(uint pid) { var h = OpenProcess(0x1000, false, pid); if (h == IntPtr.Zero) return ""; int n = 1024; var s = new StringBuilder(n); QueryFullProcessImageName(h, 0, s, ref n); CloseHandle(h); return s.ToString(); }
  static int Now(uint pid, string file) { // now PID [DUMP]: does it answer, how many threads, and a dump of it as it is
    bool hung = false; EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); if (p == pid && IsWindowVisible(h) && IsHungAppWindow(h)) hung = true; return true; }, IntPtr.Zero);
    int threads = System.Diagnostics.Process.GetProcessById((int)pid).Threads.Count; bool ok = true;
    if (file != null) { var h = OpenProcess(0x1F0FFF, false, pid); using (var f = new FileStream(file, FileMode.Create)) ok = h != IntPtr.Zero && MiniDumpWriteDump(h, pid, f.SafeFileHandle.DangerousGetHandle(), 0x1021, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero); CloseHandle(h); }
    Console.WriteLine("{\"hung\":" + (hung ? "true" : "false") + ",\"threads\":" + threads + ",\"dump\":" + (ok ? "true" : "false") + "}"); return 0;
  }
  static void Main(string[] a) {
    if (a[0] == "now") { Now(uint.Parse(a[1]), a.Length > 2 ? a[2] : null); return; }
    var since = new Dictionary<uint, DateTime>(); var done = new HashSet<uint>(); int k = 0;
    while (k < 6) {
      Thread.Sleep(2000); var hung = new HashSet<uint>();
      EnumWindows((h, l) => { uint pid; if (IsWindowVisible(h) && IsHungAppWindow(h)) { GetWindowThreadProcessId(h, out pid); hung.Add(pid); } return true; }, IntPtr.Zero);
      foreach (var pid in new List<uint>(since.Keys)) if (!hung.Contains(pid)) since.Remove(pid);
      foreach (var pid in hung) {
        if (done.Contains(pid)) continue; if (!since.ContainsKey(pid)) { since[pid] = DateTime.UtcNow; continue; }
        if ((DateTime.UtcNow - since[pid]).TotalSeconds < 20) continue; done.Add(pid); var exe = PathOf(pid); bool ours = false;
        for (int i = 1; i < a.Length; i++) if (exe.StartsWith(a[i] + "\\", StringComparison.OrdinalIgnoreCase)) ours = true;
        if (!ours) continue; Directory.CreateDirectory(a[0]);
        for (int t = 0; t < 2; t++) {
          if (t > 0) Thread.Sleep(5000); var h = OpenProcess(0x1F0FFF, false, pid); bool ok; int err = h == IntPtr.Zero ? Marshal.GetLastWin32Error() : 0;
          using (var f = new FileStream(Path.Combine(a[0], "hang-" + ++k + ".dmp"), FileMode.Create)) { ok = h != IntPtr.Zero && MiniDumpWriteDump(h, pid, f.SafeFileHandle.DangerousGetHandle(), 0x1021, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero); if (!ok && err == 0) err = Marshal.GetLastWin32Error(); }
          CloseHandle(h); File.AppendAllText(Path.Combine(a[0], "hang.txt"), DateTime.UtcNow.ToString("o") + " pid " + pid + " hang-" + k + ".dmp " + (ok ? "ok" : "failed 0x" + err.ToString("X")) + "\r\n");
        }
      }
    }
  }
}
