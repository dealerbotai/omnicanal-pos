import openpyxl
import re
from datetime import datetime

wb = openpyxl.load_workbook(r'C:\Users\gela6\Downloads\DOC-20261106-WA0124.xlsx', data_only=True)

MONTH_MAP = {
    'enero': 1, 'febrero': 2, 'marzo': 3, 'abril': 4, 'mayo': 5, 'junio': 6,
    'julio': 7, 'agosto': 8, 'sept': 9, 'septiembre': 9, 'sep': 9, 'octubre': 10, 'oct': 10,
    'noviembre': 11, 'nov': 11, 'diciembre': 12, 'dic': 12
}

print(f"Sheets in Excel: {len(wb.sheetnames)}")

for idx, name in enumerate(wb.sheetnames):
    ws = wb[name]
    title = str(ws.cell(1, 1).value or '').strip()
    
    # Try to extract week number, year, dates
    # Look for 'SEM XX' or 'Semana XX'
    sem_match = re.search(r'SEM(?:ANA)?\s*(\d+)', name, re.IGNORECASE) or re.search(r'Semana\s*(\d+)', title, re.IGNORECASE)
    week_num = int(sem_match.group(1)) if sem_match else (idx + 1)
    
    print(f"[{idx+1:02d}] Sheet: '{name}' | Title: '{title[:45]}' -> Week: {week_num}")
