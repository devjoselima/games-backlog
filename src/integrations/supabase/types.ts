export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      calendario_eventos: {
        Row: {
          concluido: boolean
          created_at: string
          data_evento: string
          id: string
          igdb_id: number | null
          imagem: string | null
          is_dlc: boolean
          jogo_id: string | null
          nota_lembrete: string | null
          plataforma: string | null
          tempo_estimado: number | null
          tipo: string
          titulo: string
          updated_at: string
          user_id: string
        }
        Insert: {
          concluido?: boolean
          created_at?: string
          data_evento: string
          id?: string
          igdb_id?: number | null
          imagem?: string | null
          is_dlc?: boolean
          jogo_id?: string | null
          nota_lembrete?: string | null
          plataforma?: string | null
          tempo_estimado?: number | null
          tipo: string
          titulo: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          concluido?: boolean
          created_at?: string
          data_evento?: string
          id?: string
          igdb_id?: number | null
          imagem?: string | null
          is_dlc?: boolean
          jogo_id?: string | null
          nota_lembrete?: string | null
          plataforma?: string | null
          tempo_estimado?: number | null
          tipo?: string
          titulo?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "calendario_eventos_jogo_id_fkey"
            columns: ["jogo_id"]
            isOneToOne: false
            referencedRelation: "jogos"
            referencedColumns: ["id"]
          },
        ]
      }
      games: {
        Row: {
          ano_jogado: number | null
          created_at: string
          data_zerado: string | null
          data_platinado: string | null
          genero: string | null
          horas_jogadas: number | null
          id: string
          imagem: string | null
          nome: string
          nota: number | null
          ordem: number | null
          plataforma: string | null
          status: string
          updated_at: string
          user_id: string
        }
        Insert: {
          ano_jogado?: number | null
          created_at?: string
          data_zerado?: string | null
          data_platinado?: string | null
          genero?: string | null
          horas_jogadas?: number | null
          id?: string
          imagem?: string | null
          nome: string
          nota?: number | null
          ordem?: number | null
          plataforma?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          ano_jogado?: number | null
          created_at?: string
          data_zerado?: string | null
          data_platinado?: string | null
          genero?: string | null
          horas_jogadas?: number | null
          id?: string
          imagem?: string | null
          nome?: string
          nota?: number | null
          ordem?: number | null
          plataforma?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      jogos: {
        Row: {
          ano_jogado: number | null
          created_at: string
          data_zerado: string | null
          data_platinado: string | null
          genero: string | null
          horas_jogadas: number | null
          id: string
          igdb_id: number | null
          imagem: string | null
          nome: string
          nota: number | null
          ordem: number | null
          fila_posicao: number | null
          plataforma: string | null
          status: string
          tempo_zerar: number | null
          tempo_platinar: number | null
          trofeus_obtidos: number | null
          trofeus_totais: number | null
          trofeus_psn: Json | null
          updated_at: string
          user_id: string
        }
        Insert: {
          ano_jogado?: number | null
          created_at?: string
          data_zerado?: string | null
          data_platinado?: string | null
          genero?: string | null
          horas_jogadas?: number | null
          id?: string
          igdb_id?: number | null
          imagem?: string | null
          nome: string
          nota?: number | null
          ordem?: number | null
          fila_posicao?: number | null
          plataforma?: string | null
          status?: string
          tempo_zerar?: number | null
          tempo_platinar?: number | null
          trofeus_obtidos?: number | null
          trofeus_totais?: number | null
          trofeus_psn?: Json | null
          updated_at?: string
          user_id?: string
        }
        Update: {
          ano_jogado?: number | null
          created_at?: string
          data_zerado?: string | null
          data_platinado?: string | null
          genero?: string | null
          horas_jogadas?: number | null
          id?: string
          igdb_id?: number | null
          imagem?: string | null
          nome?: string
          nota?: number | null
          ordem?: number | null
          fila_posicao?: number | null
          plataforma?: string | null
          status?: string
          tempo_zerar?: number | null
          tempo_platinar?: number | null
          trofeus_obtidos?: number | null
          trofeus_totais?: number | null
          trofeus_psn?: Json | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      users: {
        Row: {
          created_at: string
          email: string
          id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          email: string
          id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      trofeus_anuais: {
        Row: {
          ano: number
          created_at: string
          id: string
          psn: number
          steam: number
          total: number
          updated_at: string
          user_id: string
        }
        Insert: {
          ano: number
          created_at?: string
          id?: string
          psn?: number
          steam?: number
          total?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          ano?: number
          created_at?: string
          id?: string
          psn?: number
          steam?: number
          total?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const

