import os

from app import auth

if __name__ == "__main__":
    if auth.s.env != "testing" or auth.s.table != "MenuBrowserTests":
        raise RuntimeError("Browser fixtures require the isolated test table")
    auth.init()
    auth.add_user("editor", "EDITOR", os.environ["ADMIN_PASSWORD"])
    auth.add_user("manager", "ADMIN", os.environ["ADMIN_PASSWORD"])
