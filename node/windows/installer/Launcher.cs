//  The node's icon by the clock (plan H55): runs the node with no window,
//  starts it again after a fault, makes its drive letter, and opens its
//  settings. For Windows' own .NET Framework and its compiler (C# 5), so
//  there is nothing more to install.
//
//    CyberspaceNode.exe                 start, and open the settings page
//    CyberspaceNode.exe --background    start, saying nothing (at sign-in)
//    CyberspaceNode.exe --stop          stop the one that's running
//    CyberspaceNode.exe --remove-drive  give the drive letter back
//    ... --data DIR                     another place for its files

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Cyberspace Node")]
[assembly: AssemblyProduct("Cyberspace Node")]

static class Program
{
    const string Id = @"Local\CyberspaceNode";

    [STAThread]
    static int Main(string[] args)
    {
        string data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Cyberspace Node");
        int at = Array.IndexOf(args, "--data");
        if (at >= 0 && at + 1 < args.Length) data = Path.GetFullPath(args[at + 1]);

        if (Array.IndexOf(args, "--remove-drive") >= 0)
        {
            new Drive(data).Remove();
            return 0;
        }
        bool first;
        using (var one = new Mutex(false, Id + ".Running"))
        using (var show = new EventWaitHandle(false, EventResetMode.AutoReset, Id + ".Show"))
        using (var stop = new EventWaitHandle(false, EventResetMode.AutoReset, Id + ".Stop"))
        {
            first = Take(one, 0);
            if (Array.IndexOf(args, "--stop") >= 0)
            {
                if (first) return 0;
                stop.Set();
                return Take(one, 20000) ? 0 : 1;
            }
            if (!first)
            {
                show.Set();
                return 0;
            }
            stop.Reset();
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            if (!File.Exists(Path.Combine(data, "node.json")))
            {
                MessageBox.Show("Your node isn't set up yet. Run its installer again.", "Cyberspace Node", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return 1;
            }
            Application.Run(new Tray(data, Array.IndexOf(args, "--background") < 0, show, stop));
            one.ReleaseMutex();
        }
        return 0;
    }

    static bool Take(Mutex m, int ms)
    {
        try { return m.WaitOne(ms); }
        catch (AbandonedMutexException) { return true; }
    }
}

//  A letter for the folder chosen at setup (drive.txt: the letter, then the
//  folder), for this person alone and until they sign out, as subst makes it
class Drive
{
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool DefineDosDevice(uint flags, string device, string path);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern uint QueryDosDevice(string device, StringBuilder path, uint size);
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    static extern void SHChangeNotify(int what, uint flags, string item, IntPtr other);

    readonly string letter, folder;

    public Drive(string data)
    {
        try
        {
            string[] lines = File.ReadAllLines(Path.Combine(data, "drive.txt"));
            if (lines.Length > 1 && Regex.IsMatch(lines[0], "^[D-Z]$")) { letter = lines[0] + ":"; folder = lines[1]; }
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }

    string Now()
    {
        var b = new StringBuilder(1024);
        return QueryDosDevice(letter, b, 1024) == 0 ? null : b.ToString();
    }

    //  what went wrong, or null
    public string Make()
    {
        if (letter == null) return null;
        string now = Now();
        if (now == @"\??\" + folder) return null;
        if (now != null) return "Drive " + letter + " is something else just now, so your folder hasn't got it.";
        if (!Directory.Exists(folder) || !DefineDosDevice(0, letter, folder)) return "Drive " + letter + " couldn't be made for " + folder + ".";
        SHChangeNotify(0x100, 5, letter + "\\", IntPtr.Zero);
        return null;
    }

    public void Remove()
    {
        if (letter == null || Now() != @"\??\" + folder) return;
        //  only ours: DDD_REMOVE_DEFINITION | DDD_EXACT_MATCH_ON_REMOVE
        DefineDosDevice(2 | 4, letter, folder);
        SHChangeNotify(0x80, 5, letter + "\\", IntPtr.Zero);
    }
}

class Tray : ApplicationContext
{
    const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    const string RunName = "CyberspaceNode";
    const int AgainMs = 10000;

    readonly string app = AppDomain.CurrentDomain.BaseDirectory;
    readonly string data, kept, log;
    readonly NotifyIcon icon = new NotifyIcon();
    readonly ToolStripMenuItem state = new ToolStripMenuItem("Starting") { Enabled = false };
    readonly ToolStripMenuItem atSignIn = new ToolStripMenuItem("Start when I sign in to Windows");
    readonly Control ui = new Control();
    readonly object writing = new object();
    readonly System.Windows.Forms.Timer again = new System.Windows.Forms.Timer { Interval = AgainMs };
    Process node;
    bool quitting, openWhenUp, toldRefused;

    public Tray(string data, bool open, WaitHandle show, WaitHandle stop)
    {
        this.data = data;
        kept = Path.Combine(data, "node-data");
        log = Path.Combine(kept, "node.log");
        openWhenUp = open;
        Directory.CreateDirectory(kept);
        ui.CreateControl();
        IntPtr made = ui.Handle;

        var menu = new ContextMenuStrip();
        menu.Items.Add(state);
        menu.Items.Add(new ToolStripSeparator());
        var settings = new ToolStripMenuItem("My node's settings", null, delegate { OpenSettings(); });
        settings.Font = new Font(settings.Font, FontStyle.Bold);
        menu.Items.Add(settings);
        menu.Items.Add("My files on the hub", null, delegate { OpenHub(); });
        menu.Items.Add("Show the log", null, delegate { Open("notepad.exe", "\"" + log + "\""); });
        menu.Items.Add(new ToolStripSeparator());
        atSignIn.Click += delegate { SetAtSignIn(!AtSignIn()); };
        menu.Items.Add(atSignIn);
        menu.Items.Add("Stop the node", null, delegate { Quit(); });
        menu.Opening += delegate { atSignIn.Checked = AtSignIn(); };

        icon.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        icon.ContextMenuStrip = menu;
        icon.DoubleClick += delegate { OpenSettings(); };
        icon.BalloonTipClicked += delegate { OpenSettings(); };
        icon.Visible = true;
        Say("starting");

        ThreadPool.RegisterWaitForSingleObject(show, delegate { OnUi(OpenSettings); }, null, -1, false);
        ThreadPool.RegisterWaitForSingleObject(stop, delegate { OnUi(Quit); }, null, -1, true);
        SystemEvents.SessionEnding += delegate { OnUi(Quit); };
        again.Tick += delegate { again.Stop(); Start(); };

        string drive = new Drive(data).Make();
        if (drive != null) Balloon(drive);
        Start();
    }

    void OnUi(Action what)
    {
        try { ui.BeginInvoke(what); }
        catch (InvalidOperationException) { }
    }

    void Say(string how)
    {
        state.Text = "Your node is " + how;
        icon.Text = "Cyberspace Node: " + how;
    }

    void Balloon(string words)
    {
        icon.ShowBalloonTip(10000, "Cyberspace Node", words, ToolTipIcon.Info);
    }

    void Start()
    {
        if (quitting) return;
        try
        {
            if (File.Exists(log) && new FileInfo(log).Length > 5000000)
            {
                File.Delete(log + ".old");
                File.Move(log, log + ".old");
            }
        }
        catch (IOException) { }
        var how = new ProcessStartInfo(Path.Combine(app, "node.exe"), "\"" + Path.Combine(app, "src", "main.ts") + "\" \"" + Path.Combine(data, "node.json") + "\"")
        {
            WorkingDirectory = data, UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8,
        };
        how.EnvironmentVariables["CYBERNODE_LAUNCHER"] = "1";
        //  Node's own settings from elsewhere aren't for this one
        how.EnvironmentVariables.Remove("NODE_OPTIONS");
        var p = new Process { StartInfo = how, EnableRaisingEvents = true };
        p.OutputDataReceived += delegate(object o, DataReceivedEventArgs e) { Heard(e.Data); };
        p.ErrorDataReceived += delegate(object o, DataReceivedEventArgs e) { Heard(e.Data); };
        p.Exited += delegate { int code = p.ExitCode; OnUi(delegate { Ended(p, code); }); };
        try
        {
            p.Start();
            node = p;
            p.BeginOutputReadLine();
            p.BeginErrorReadLine();
        }
        catch (Exception e)
        {
            Heard("the launcher couldn't start the node: " + e.Message);
            Say("not running: it couldn't start");
            Balloon("Your node couldn't start. Its log says why.");
        }
    }

    void Heard(string line)
    {
        if (line == null) return;
        lock (writing)
        {
            try { File.AppendAllText(log, line + Environment.NewLine, new UTF8Encoding(false)); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
        if (line.EndsWith(" connected to the hub")) OnUi(delegate { toldRefused = false; Say("connected"); });
        else if (line.Contains(" the hub refused this node's token")) OnUi(Refused);
        else if (line.Contains("couldn't connect to the hub") || line.Contains(" the connection to the hub ended") || line.Contains(" the hub ended the connection")) OnUi(delegate { Say("not connected: trying again"); });
        else if (line.Contains(" or open ") && line.Contains("open-settings.html")) OnUi(delegate { if (openWhenUp) OpenSettings(); });
    }

    //  only its owner can mend it: said once, and how, on the settings page
    void Refused()
    {
        Say("not connected: it needs a new token");
        if (toldRefused) return;
        toldRefused = true;
        Balloon("The hub doesn't accept your node's token. Click here to give it a new one.");
    }

    void Ended(Process p, int code)
    {
        if (p != node) return;
        node = null;
        if (quitting) { Gone(); return; }
        if (code == 1 || code == 3)
        {
            Say(code == 3 ? "not running: another one is" : "not running: it couldn't start");
            Balloon(code == 3 ? "Another node is running on this computer already, so this one hasn't started." : "Your node couldn't start. Its log says why.");
            return;
        }
        Say("starting again");
        Heard(DateTime.UtcNow.ToString("o") + " it stopped (" + code + "): starting it again in 10 seconds");
        again.Start();
    }

    void OpenSettings()
    {
        string page = Path.Combine(kept, "open-settings.html");
        if (node == null && !again.Enabled) { Start(); openWhenUp = true; return; }
        if (!File.Exists(page)) { openWhenUp = true; return; }
        openWhenUp = false;
        Open(page, "");
    }

    void OpenHub()
    {
        //  (only a name of a site is taken from the file)
        Match m = Regex.Match(File.ReadAllText(Path.Combine(data, "node.json")), "\"domain\"\\s*:\\s*\"([A-Za-z0-9.-]+)\"");
        if (m.Success) Open("https://" + m.Groups[1].Value + "/node", "");
    }

    void Open(string what, string with)
    {
        try { Process.Start(new ProcessStartInfo(what, with) { UseShellExecute = true }); }
        catch (Exception e) { Balloon("Couldn't open it: " + e.Message); }
    }

    static bool AtSignIn()
    {
        using (RegistryKey k = Registry.CurrentUser.OpenSubKey(RunKey)) return k != null && k.GetValue(RunName) != null;
    }

    static void SetAtSignIn(bool on)
    {
        using (RegistryKey k = Registry.CurrentUser.CreateSubKey(RunKey))
        {
            if (on) k.SetValue(RunName, "\"" + Application.ExecutablePath + "\" --background");
            else k.DeleteValue(RunName, false);
        }
    }

    //  The node is asked to stop, so the hub is told; one that doesn't is ended
    void Quit()
    {
        if (quitting) return;
        quitting = true;
        again.Stop();
        Say("stopping");
        Process p = node;
        if (p == null) { Gone(); return; }
        try { p.StandardInput.Close(); }
        catch (Exception) { }
        var late = new System.Windows.Forms.Timer { Interval = 6000 };
        late.Tick += delegate
        {
            late.Stop();
            try { if (!p.HasExited) p.Kill(); }
            catch (Exception) { }
        };
        late.Start();
    }

    void Gone()
    {
        icon.Visible = false;
        icon.Dispose();
        ExitThread();
    }
}
