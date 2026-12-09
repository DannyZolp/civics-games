def main() -> None:
    import tkinter as tk
    from .gui import Processor

    root = tk.Tk()
    Processor(root)
    root.mainloop()
