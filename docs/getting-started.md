# Getting started with SelectInto

SelectInto runs SQL Server queries over CSV and Excel files, in the browser. **No file is uploaded**: there is no server, and the
browser blocks the page from contacting any other site.

![Four tables, and a query that joins them by owner](images/desktop.png)

**Other pages:** [README](../README.md) · [Specification](../SPEC.md)

---

## What you need

- A current version of Edge or Chrome, on Windows or Android.
- The app: https://csv-sql-tables.vercel.app, or a copy on your own PC (below).

Your organization's policy still decides whether patient data may be opened in this tool on your device.

### Install it as an app

Open the gear (**Display settings**), then **Install as an app**. After the first visit it works without a network.

### Run it locally

On a Windows PC, in a copy of the repository:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\setup-windows.ps1 -Run     # http://localhost:5173
```

It installs Git and Node.js if they are missing, then the packages. Use `-CheckOnly` instead of `-Run` to see what is
missing without installing anything, or `-Browser -Check` to run the checks. By hand, `npm ci` and `npm run dev` do the
same.

## Your first query

1. **Add files**: drop CSV or Excel files on the page, or press **Ctrl+O**. Each becomes a table named after its file. With no file
   to hand, press **Try it with sample data**.
2. **Write a query**: `SELECT TOP 100 * FROM claims`. **Ctrl+Space** suggests tables and columns, and the **Examples** menu
   has queries to start from.
3. **Run it**: **F5** or **Ctrl+Enter**. With part of the text selected, only that part runs.
4. **Keep the result**: `SELECT … INTO #name` makes a new table you can query again, and **Ctrl+S** saves the result as CSV.

A result table lives until the page closes, so save what you need. Your query text, history and saved queries are kept on
this device; file contents are not.

**Profile columns**, in the **⋯** menu of a table, shows what a new file holds before you query it: blanks, distinct values,
range and most common values.

## Find any action

**Ctrl+K**, **/** outside the editor, or the search box opens the command palette. Type part of an action, or start with
**?** to see only the actions that have a key. **?** or **F1** lists every shortcut, and **⋯** in the header holds what the
bar has no room for. **Back** and **Esc** close whatever is open.

## Make it yours

The gear holds the display settings, the same ones as in the owner's other apps: theme, header, density, text size and
button size. They apply at once and stay on this device.

## Before you compare results with SQL Server

A few things differ, such as trailing spaces and dividing by zero. When one affects your query, the **Messages** tab says so. Read
[Differences from SQL Server](../README.md#differences-from-sql-server) first; **Help** in the app has the same list.
