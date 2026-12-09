import os
from pathlib import Path
from queue import Empty, Queue
from shutil import which
from tempfile import TemporaryDirectory
from threading import Thread
import tkinter as tk
from tkinter import filedialog, messagebox, ttk

from .api import sign_in
from .batch import Recording, Replacement, process_batch
from .media import Transcriber


MEDIA_TYPES = [
    (
        "Video and audio",
        "*.mp4 *.mov *.mkv *.webm *.avi *.m4v *.mts *.mp3 *.m4a *.wav *.flac *.ogg *.aac *.opus *.aiff",
    ),
    ("All files", "*"),
]


class Processor:
    def __init__(self, root):
        self.root = root
        root.title("Event media processor")
        self.frame = ttk.Frame(root, padding=18)
        self.frame.pack(fill="both", expand=True)
        self.frame.columnconfigure(1, weight=1)
        self.messages = Queue()
        self.status = tk.StringVar()
        self.busy = False
        self.api = None
        self.items = []
        self.submitted = False
        self.temp = TemporaryDirectory(prefix="event-recordings-")
        self.transcriber = Transcriber(os.getenv("WHISPER_MODEL", "base"))
        root.protocol("WM_DELETE_WINDOW", self.close)
        self.login_form()
        root.after(75, self.poll)

    def close(self):
        if self.busy:
            messagebox.showinfo(
                "Work in progress", "Keep this window open until processing finishes."
            )
            return
        self.temp.cleanup()
        self.root.destroy()

    def poll(self):
        try:
            while True:
                callback, args = self.messages.get_nowait()
                callback(*args)
        except Empty:
            pass
        self.root.after(75, self.poll)

    def background(self, message, work, success):
        self.busy = True
        self.status.set(message)
        self.controls()

        def finished(result, error):
            self.busy = False
            if error:
                self.status.set(error)
            else:
                success(result)
            self.controls()

        def run():
            try:
                result = work()
            except Exception as exc:
                self.messages.put((finished, (None, str(exc) or type(exc).__name__)))
            else:
                self.messages.put((finished, (result, None)))

        Thread(target=run, daemon=True).start()

    def login_form(self):
        self.root.geometry("580x320")
        self.entries = []
        url = os.getenv("SUPABASE_URL") or os.getenv(
            "VITE_SUPABASE_URL", "http://127.0.0.1:54321"
        )
        key = os.getenv("SUPABASE_PUBLISHABLE_KEY") or os.getenv(
            "VITE_SUPABASE_PUBLISHABLE_KEY", ""
        )
        for index, (name, value) in enumerate(
            [
                ("Project URL", url),
                ("Publishable key", key),
                ("Email", ""),
                ("Password", ""),
            ]
        ):
            ttk.Label(self.frame, text=name).grid(
                row=index, column=0, sticky="w", padx=(0, 14)
            )
            entry = ttk.Entry(self.frame, show="•" if name == "Password" else "")
            entry.grid(row=index, column=1, sticky="ew", pady=4)
            entry.insert(0, value)
            self.entries.append(entry)
        self.entries[2].focus()
        self.entries[3].bind("<Return>", lambda _: self.login())
        self.login_button = ttk.Button(self.frame, text="Sign in", command=self.login)
        self.login_button.grid(row=4, column=1, sticky="e", pady=8)
        ttk.Label(self.frame, textvariable=self.status, wraplength=510).grid(
            row=5, columnspan=2, sticky="w"
        )

    def login(self):
        if self.busy:
            return
        url, key, email, password = (entry.get() for entry in self.entries)

        def load():
            api = sign_in(url.strip(), key.strip(), email.strip(), password)
            return api, api.seasons()

        self.background("Signing in…", load, self.workspace)

    def workspace(self, result):
        self.api, self.seasons = result
        for widget in self.frame.winfo_children():
            widget.destroy()
        self.entries.clear()
        self.root.geometry("890x460")
        self.root.minsize(660, 360)
        self.events = []
        self.parts = []
        for index, label in enumerate(("Season", "Event")):
            ttk.Label(self.frame, text=label).grid(
                row=index, column=0, sticky="w", padx=(0, 12)
            )
        self.season = ttk.Combobox(
            self.frame, values=[name for _, name in self.seasons]
        )
        self.event = ttk.Combobox(self.frame)
        self.season.grid(row=0, column=1, sticky="ew", pady=3)
        self.event.grid(row=1, column=1, sticky="ew", pady=3)
        self.season.bind("<<ComboboxSelected>>", lambda _: self.load_events())
        self.event.bind("<<ComboboxSelected>>", self.event_selected)

        ttk.Label(self.frame, text="Existing recording").grid(
            row=2, column=0, sticky="w"
        )
        replacements = ttk.Frame(self.frame)
        replacements.grid(row=2, column=1, sticky="ew", pady=3)
        self.part = ttk.Combobox(replacements)
        self.part.pack(side="left", fill="x", expand=True)
        self.part.bind("<<ComboboxSelected>>", lambda _: self.controls())
        self.replace = ttk.Button(
            replacements, text="Replace video…", command=self.replace_file
        )
        self.replace.pack(side="left", padx=(6, 0))

        bar = ttk.Frame(self.frame)
        bar.grid(row=3, columnspan=2, sticky="ew", pady=8)
        self.add = ttk.Button(bar, text="Add files…", command=self.add_files)
        self.remove = ttk.Button(bar, text="Remove selected", command=self.remove_files)
        self.start = ttk.Button(bar, text="Upload and transcribe", command=self.process)
        self.reset = ttk.Button(bar, text="New batch", command=self.new_batch)
        for button in (self.add, self.remove, self.start, self.reset):
            button.pack(side="left", padx=(0, 6))

        columns = ("part", "file", "upload", "transcript")
        self.table = ttk.Treeview(
            self.frame, columns=columns, show="headings", height=7
        )
        for column, name, width in zip(
            columns, ("Part", "File", "Upload", "Transcript"), (50, 245, 170, 200)
        ):
            self.table.heading(column, text=name)
            self.table.column(column, width=width, stretch=column != "part")
        self.table.grid(row=4, columnspan=2, sticky="nsew")
        self.frame.rowconfigure(4, weight=1)
        self.table.bind("<<TreeviewSelect>>", lambda _: self.controls())
        self.table.bind("<Double-1>", self.details)
        scroll = ttk.Scrollbar(self.frame, command=self.table.yview)
        scroll.grid(row=4, column=2, sticky="ns")
        self.table.configure(yscrollcommand=scroll.set)
        ttk.Label(self.frame, textvariable=self.status, wraplength=620).grid(
            row=5, columnspan=2, sticky="w", pady=(8, 0)
        )
        self.status.set("Choose a season." if self.seasons else "No seasons available.")

    def controls(self):
        if self.api is None:
            self.login_button.configure(state="disabled" if self.busy else "normal")
            return
        choosing = not self.busy and not self.items
        self.season.configure(state="readonly" if choosing else "disabled")
        self.event.configure(
            state="readonly" if choosing and self.events else "disabled"
        )
        self.part.configure(state="readonly" if choosing and self.parts else "disabled")
        self.replace.configure(
            state="normal" if choosing and self.part.current() >= 0 else "disabled"
        )
        editable = not self.busy and not self.submitted
        ready = self.event.current() >= 0
        replacing = any(item.replacement for item in self.items)
        unfinished = any(not item.complete for item in self.items)
        for button, enabled in (
            (self.add, editable and ready and not replacing),
            (self.remove, editable and self.table.selection()),
            (self.start, not self.busy and ready and unfinished),
            (self.reset, not self.busy and self.submitted),
        ):
            button.configure(state="normal" if enabled else "disabled")
        start_label = "Replace video" if replacing else "Upload and transcribe"
        if self.submitted and not self.busy and unfinished:
            start_label = "Retry unfinished work"
        self.start.configure(text=start_label)

    def load_events(self):
        self.clear_parts()
        self.event.set("")
        self.events = []
        self.event.configure(values=[])
        season_id = self.seasons[self.season.current()][0]

        def loaded(rows):
            self.events = rows
            self.event.configure(values=[name for _, name in rows])
            self.status.set(
                "Choose an event." if rows else "This season has no published events."
            )

        self.background("Loading events…", lambda: self.api.events(season_id), loaded)

    def clear_parts(self):
        self.parts = []
        self.part.set("")
        self.part.configure(values=[])

    def event_selected(self, _=None):
        self.clear_parts()
        event_id = self.events[self.event.current()][0]

        def loaded(parts):
            self.parts = parts
            self.part.configure(
                values=[
                    f"Part {row['part_number']} · {row['cloudflare_stream_id'] or 'No linked video'}"
                    for row in parts
                ]
            )
            if len(parts) == 1:
                self.part.current(0)
            self.status.set(
                "Select an existing part to replace, or add new recordings."
                if parts
                else "No existing parts. Add recordings to this event."
            )

        self.background(
            "Loading recording parts…", lambda: self.api.parts(event_id), loaded
        )

    def replace_file(self):
        index = self.part.current()
        if index < 0 or self.busy or self.items:
            return
        row = self.parts[index]
        name = filedialog.askopenfilename(
            title=f"Replace recording for part {row['part_number']}",
            filetypes=MEDIA_TYPES,
        )
        if not name:
            return
        path = Path(name)
        if not messagebox.askyesno(
            "Replace recording?",
            f"Use {path.name} for part {row['part_number']} of {self.event.get()}? "
            "The saved transcript and its timestamps will be kept.",
        ):
            return
        item = Recording(
            path,
            id=row["id"],
            part=row["part_number"],
            replacement=Replacement(row["cloudflare_stream_id"]),
        )
        self.items.append(item)
        self.table.insert(
            "", "end", iid=item.id, values=(item.part, path.name, "Queued", "Preserved")
        )
        self.controls()
        self.process()

    def add_files(self):
        files = filedialog.askopenfilenames(
            title="Select event recordings", filetypes=MEDIA_TYPES
        )
        paths = {item.path for item in self.items}
        for name in files:
            path = Path(name)
            if path not in paths:
                paths.add(path)
                item = Recording(path)
                self.items.append(item)
                self.table.insert(
                    "", "end", iid=item.id, values=("—", path.name, "Queued", "Queued")
                )
        self.status.set("Files will be appended in the order shown.")
        self.controls()

    def remove_files(self):
        selected = self.table.selection()
        self.items = [item for item in self.items if item.id not in selected]
        self.table.delete(*selected)
        self.controls()

    def details(self, event):
        row = self.table.identify_row(event.y)
        if row:
            part, name, upload, transcript = self.table.item(row, "values")
            messagebox.showinfo(
                name, f"Part {part}\n\nUpload: {upload}\n\nTranscript: {transcript}"
            )

    def process(self):
        missing = [name for name in ("ffmpeg", "ffprobe") if which(name) is None]
        if missing:
            self.status.set("Install on PATH: " + ", ".join(missing))
            return
        self.submitted = True
        event_id = self.events[self.event.current()][0]

        def report(item_id, column, message):
            self.messages.put((self.table.set, (item_id, column, message)))

        def finished(_):
            done = sum(item.complete for item in self.items)
            self.status.set(
                f"{done} of {len(self.items)} recordings complete."
                + (
                    " Double-click a row for error details."
                    if done < len(self.items)
                    else ""
                )
            )

        self.background(
            "Processing recordings…",
            lambda: process_batch(
                self.api,
                event_id,
                self.items,
                Path(self.temp.name),
                self.transcriber,
                report,
            ),
            finished,
        )

    def new_batch(self):
        if any(not item.complete for item in self.items):
            if not messagebox.askyesno(
                "Leave unfinished batch?",
                "Starting a new batch discards local retry progress.",
            ):
                return
        self.temp.cleanup()
        self.temp = TemporaryDirectory(prefix="event-recordings-")
        self.table.delete(*self.table.get_children())
        self.items.clear()
        self.submitted = False
        self.event_selected()
