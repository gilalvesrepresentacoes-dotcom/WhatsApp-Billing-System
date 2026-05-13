import * as React from "react"
import { format, parseISO } from "date-fns"
import { ptBR } from "date-fns/locale"
import { CalendarIcon, X } from "lucide-react"
import { Calendar } from "@/components/ui/calendar"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

interface DatePickerButtonProps {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  clearable?: boolean
  "data-testid"?: string
}

export function DatePickerButton({
  value,
  onChange,
  placeholder = "dd/mm/aaaa",
  clearable,
  ...rest
}: DatePickerButtonProps) {
  const [open, setOpen] = React.useState(false)

  const selected = value ? parseISO(value) : undefined

  const handleSelect = (day: Date | undefined) => {
    onChange(day ? format(day, "yyyy-MM-dd") : "")
    setOpen(false)
  }

  return (
    <div className="flex items-center gap-1">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            data-testid={rest["data-testid"]}
            className={cn(
              "h-7 px-2 gap-1.5 text-xs font-normal justify-start min-w-[120px]",
              !selected && "text-muted-foreground"
            )}
          >
            <CalendarIcon className="h-3.5 w-3.5 shrink-0" />
            {selected ? format(selected, "dd/MM/yyyy") : placeholder}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar
            mode="single"
            selected={selected}
            onSelect={handleSelect}
            locale={ptBR}
            captionLayout="dropdown"
            initialFocus
            formatters={{
              formatWeekdayName: (date) =>
                date.toLocaleDateString("pt-BR", { weekday: "narrow" }),
            }}
          />
        </PopoverContent>
      </Popover>
      {clearable && selected && (
        <button
          type="button"
          onClick={() => onChange("")}
          title="Limpar data"
          className="h-7 w-7 flex items-center justify-center rounded border border-input bg-background hover:bg-destructive/10 hover:border-destructive/40 hover:text-destructive text-muted-foreground transition-colors"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  )
}
