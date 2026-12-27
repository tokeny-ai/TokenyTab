// Base styles load first so component CSS can refine them; motion and material layers load last.
import "./styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { NewTab } from "./shell/NewTab";
import { ShellProvider } from "./shell/ShellProvider";
import "./motion.css";
import "./material.css";
import "./home-preview.css";

createRoot(document.getElementById("root")!).render(
	<StrictMode>
		<ShellProvider surface="newtab">
			<NewTab />
		</ShellProvider>
	</StrictMode>,
);
