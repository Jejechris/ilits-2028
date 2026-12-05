import type { Membership } from "@/modules/access/policy";
import type { FinanceAction, FinanceDetail, Summary } from "@/modules/finance/types";

export interface Database {
  public: {
    Tables: {
      workspace_members: {
        Row: { workspace_id: string; user_id: string; role: Membership["role"]; position: Membership["position"] };
        Insert: never;
        Update: never;
        Relationships: [{
          foreignKeyName: "workspace_members_workspace_id_fkey";
          columns: ["workspace_id"];
          isOneToOne: false;
          referencedRelation: "workspaces";
          referencedColumns: ["id"];
        }];
      };
      workspaces: {
        Row: { id: string; name: string; created_at: string };
        Insert: never;
        Update: never;
        Relationships: [];
      };
    };
    Views: Record<never, never>;
    Functions: {
      finance_summary: { Args: { p_workspace: string }; Returns: Summary };
      finance_detail: { Args: { p_workspace: string; p_page?: number }; Returns: FinanceDetail };
      finance_write: {
        Args: { p_workspace: string; p_action: FinanceAction; p_input: Record<string, string | string[]>; p_request: string };
        Returns: string;
      };
    };
  };
}
