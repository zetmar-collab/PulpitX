import { Component, type ReactNode } from "react";
import { exportBackup, runningOnDesktop } from "../desktop";
import { errorText } from "../errors";
import { fileStamp, rawDump } from "../storage";

type State = { error: unknown; note: string };

/** Zamiast pustego okna po awarii: komunikat i możliwość uratowania danych. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null, note: "" };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error: error ?? new Error("Nieznany błąd") };
  }

  rescue = async () => {
    try {
      if (runningOnDesktop()) {
        const path = await exportBackup(rawDump(), fileStamp());
        this.setState({ note: `Dane zapisane: ${path}` });
      } else {
        await navigator.clipboard.writeText(rawDump());
        this.setState({ note: "Dane skopiowane do schowka." });
      }
    } catch (error) {
      this.setState({ note: errorText(error, "Nie udało się zapisać danych.") });
    }
  };

  render() {
    if (this.state.error === null) return this.props.children;
    return (
      <div className="crash" role="alert">
        <h1>Coś poszło nie tak</h1>
        <p>Twoje szkice są nadal na tym komputerze. Uruchom edytor ponownie, a jeśli to nie pomoże, zapisz dane do pliku.</p>
        <p className="quiet">{errorText(this.state.error, "Nieznany błąd")}</p>
        <div className="actions">
          <button type="button" onClick={() => window.location.reload()}>
            Uruchom ponownie
          </button>
          <button type="button" onClick={() => void this.rescue()}>
            Zapisz dane do pliku
          </button>
        </div>
        {this.state.note && <p role="status">{this.state.note}</p>}
      </div>
    );
  }
}
