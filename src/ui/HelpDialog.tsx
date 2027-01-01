import { clearEverything, openDialog } from "../state/store.ts";
import { Dialog } from "./Dialog.tsx";

/** What runs, what differs from SQL Server, and what is kept where. The app's only documentation inside the app. */
export function HelpDialog() {
  return (
    <Dialog title="Help: T-SQL here, and your data" onClose={() => openDialog(null)} className="wide">
      <div className="help">
        <h3>Making and saving tables</h3>
        <ul>
          <li>
            <code>SELECT … INTO #name</code> makes a table. Running it again replaces <code>#name</code>;{" "}
            <code>INTO name</code> without # never replaces anything.
          </li>
          <li>
            <code>#name</code> and <code>name</code> are the same table, so only one of them can exist.
          </li>
          <li>Loaded files are never changed. Dropping one removes it from the app, not from the disk.</li>
          <li>The grid shows at most 10,000 rows. Saving always writes the complete result.</li>
        </ul>
        <h3>How files are read</h3>
        <ul>
          <li>
            A column becomes a number or a date only when every value in it qualifies. A leading zero, or more than 15
            digits, keeps it text, so NDC, MRN and ZIP values survive.
          </li>
          <li>
            Empty cells are NULL, and so are quoted empty ones (<code>""</code>), so <code>= ''</code> does not find
            them.
          </li>
          <li>
            Dates are written back as yyyy-MM-dd, and decimals with four places. Set a column to text to keep it exactly
            as it was.
          </li>
          <li>
            Each visible Excel sheet with data becomes a table. Zeros that a format such as 00000000000 shows are kept;
            zeros Excel already removed are gone. Formulas give their last saved result.
          </li>
          <li>Dates with two-digit years stay text, because the century would be a guess.</li>
        </ul>
        <h3>Where this differs from SQL Server</h3>
        <p>When one of the main differences affects a query, Messages says so after it runs.</p>
        <ul>
          <li>
            <strong>Trailing spaces count.</strong> <code>'BOB' = 'BOB '</code> is false. Use Trim text in a file’s
            import options.
          </li>
          <li>
            Text joined to a number with + gives text (<code>'5' + 3</code> is 53, not 8).
          </li>
          <li>
            EXCEPT and INTERSECT compare text exactly, including case. <code>=</code>, LIKE, joins, GROUP BY, DISTINCT
            and UNION ignore case.
          </li>
          <li>Dividing by zero gives NULL instead of an error.</li>
          <li>AVG of whole numbers keeps its decimals.</li>
          <li>DATEPART(week) and DATEDIFF(week) count weeks from Monday.</li>
          <li>CONVERT to text supports styles 23, 101, 112, 120 and 121; FORMAT supports date patterns only.</li>
          <li>
            <code>DECLARE</code> and <code>SET</code> work for single values, until the next GO. SELECT @n = … and table
            variables do not.
          </li>
          <li>UPDATE, DELETE, INSERT, procedures, PIVOT, TOP … PERCENT and WITH TIES are not supported.</li>
        </ul>
        <h3>Privacy</h3>
        <ul>
          <li>
            Files are read by the browser and never sent anywhere: there is no server, and the page’s security policy
            blocks requests to other sites.
          </li>
          <li>
            This device remembers your query text, saved queries, history, options and which files were open, not what
            is in them. History can be switched off in the History panel.
          </li>
          <li>
            Your organization’s policy still decides whether patient data may be opened in this tool on this device.
          </li>
        </ul>
        <button className="danger" onClick={() => void clearEverything()}>
          Clear everything…
        </button>
      </div>
    </Dialog>
  );
}
